#!/usr/bin/env python3
"""Firestore security-rules tests against the local Firebase emulators.

Emulator only: uses a demo-* project id, which can never reach production.
Start emulators first (firebase-tools >= 16 needs JDK 25; the IPv4 flag
works around emulator netty failures on some VMs), e.g.:
  JAVA_TOOL_OPTIONS=-Djava.net.preferIPv4Stack=true \
    firebase emulators:start --only auth,firestore --project demo-school-rules-test
Then:
  python3 scripts/firestore-rules-test.py

Seeds via the emulator "owner" bypass token, creates Auth-emulator users,
and asserts allow/deny per REST request. Exit code 1 on any failure.
"""
import json
import sys
import urllib.error
import urllib.request

PROJECT = "demo-school-rules-test"
AUTH = "http://127.0.0.1:9099"
FS = f"http://127.0.0.1:8080/v1/projects/{PROJECT}/databases/(default)/documents"

results = []


def req(method, url, body=None, token=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(url, data=data, method=method)
    r.add_header("Content-Type", "application/json")
    if token:
        r.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(r) as resp:
            return resp.status, resp.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()


def fields(d):
    out = {}
    for k, v in d.items():
        if isinstance(v, bool):
            out[k] = {"booleanValue": v}
        elif isinstance(v, int):
            out[k] = {"integerValue": str(v)}
        elif isinstance(v, float):
            out[k] = {"doubleValue": v}
        elif isinstance(v, str):
            out[k] = {"stringValue": v}
        elif v is None:
            out[k] = {"nullValue": None}
        elif isinstance(v, list):
            out[k] = {"arrayValue": {"values": [fields({"x": i})["x"] for i in v]}}
        elif isinstance(v, dict):
            out[k] = {"mapValue": {"fields": fields(v)}}
    return out


def doc(d):
    return {"fields": fields(d)}


def check(name, expect_allow, status, detail=""):
    ok = (status in (200, 201)) if expect_allow else (status in (401, 403))
    results.append((ok, name, status))
    print(f"{'PASS' if ok else 'FAIL'}  {name}  -> HTTP {status}"
          + ("" if ok else f"  (expected {'allow' if expect_allow else 'deny'}) {detail[:300]}"))


def sign_up(email, verified=False, claims=None, uid_override=None):
    """Mint an unsigned emulator JWT (alg=none), as rules-unit-testing does.
    The Firestore emulator trusts these claims; production never sees them."""
    import base64, time
    uid = uid_override or email.split("@")[0].replace(".", "_") + "_uid"
    def b64(o):
        return base64.urlsafe_b64encode(json.dumps(o).encode()).rstrip(b"=").decode()
    now = int(time.time())
    token = b64({"alg": "none", "typ": "JWT"}) + "." + b64({**(claims or {}),
        "user_id": uid, "sub": uid, "email": email,
        "email_verified": verified, "aud": PROJECT,
        "iss": f"https://securetoken.google.com/{PROJECT}",
        "iat": now, "exp": now + 3600,
        "firebase": {"identities": {"email": [email]},
                     "sign_in_provider": "password"},
    }) + "."
    return uid, token


def seed(path, data):
    s, b = req("PATCH", f"{FS}/{path}", doc(data), token="owner")
    assert s == 200, (path, s, b)


def get(path, token=None):
    return req("GET", f"{FS}/{path}", token=token)


def patch(path, data, token=None):
    return req("PATCH", f"{FS}/{path}", doc(data), token=token)


def create(coll, doc_id, data, token=None):
    return req("POST", f"{FS}/{coll}?documentId={doc_id}", doc(data), token=token)


def delete(path, token=None):
    return req("DELETE", f"{FS}/{path}", token=token)


def list_coll(coll, token=None):
    return req("GET", f"{FS}/{coll}?pageSize=10", token=token)


def run_query(coll, filters, token=None):
    """Structured query with equality filters: [(field, value), ...]."""
    def val(v):
        if isinstance(v, bool):
            return {"booleanValue": v}
        return {"stringValue": v}
    body = {"structuredQuery": {
        "from": [{"collectionId": coll}],
        "where": {"compositeFilter": {"op": "AND", "filters": [
            {"fieldFilter": {"field": {"fieldPath": f}, "op": "EQUAL",
                             "value": val(v)}} for f, v in filters]}},
    }}
    return req("POST", f"{FS}:runQuery", body, token=token)


def main():
    # Repeatable runs: clear emulator data first (demo project only).
    req("DELETE",
        f"http://127.0.0.1:8080/emulator/v1/projects/{PROJECT}"
        "/databases/(default)/documents")
    # ---- users ----
    admin_uid, admin = sign_up("admin@test.school", verified=True)
    teacher_uid, teacher = sign_up("teacher@test.school", verified=True)
    teacher2_uid, teacher2 = sign_up("teacher2@test.school", verified=True)
    parent_uid, parent = sign_up("parent@test.school", verified=True)
    student_uid, student = sign_up("student@test.school", verified=True)
    unprov_uid, unprov = sign_up("unprov@test.school", verified=True)
    legacy_uid, legacy = sign_up("legacy@test.school", verified=True)
    unver_uid, unver = sign_up("unverified@test.school", verified=False)

    seed(f"users/{admin_uid}", {"email": "admin@test.school", "role": "Admin"})
    seed(f"users/{teacher_uid}", {"email": "teacher@test.school", "role": "Teacher",
                                  "staff_id": "staff1"})
    seed(f"users/{teacher2_uid}", {"email": "teacher2@test.school", "role": "Teacher",
                                   "staff_id": "staff2"})
    seed(f"users/{parent_uid}", {"email": "parent@test.school", "role": "Parent",
                                 "student_ids": ["s1"]})
    seed(f"users/{student_uid}", {"email": "student@test.school", "role": "Student",
                                  "student_id": "s1"})
    # legacy email-keyed records (no uid doc)
    seed("users/legacy@test.school", {"email": "legacy@test.school", "role": "Teacher",
                                      "staff_id": "staff9"})
    seed("users/unverified@test.school", {"email": "unverified@test.school", "role": "Admin"})

    # ---- seed data ----
    seed("assignments/ct_class1", {"type": "class_teacher", "class_id": "class1",
                                   "email": "teacher@test.school"})
    seed("assignments/st_class1_sub1", {"type": "subject_teacher", "class_id": "class1",
                                        "subject_id": "sub1", "email": "teacher@test.school"})
    seed("students/s1", {"name": "Student One", "class_id": "class1"})
    seed("students/s2", {"name": "Student Two", "class_id": "class2"})
    seed("classes/class1", {"name": "Grade 5", "section": "A"})
    seed("settings/school", {"name": "Test School"})
    seed("settings/admin_settings", {"secretish": "x"})
    seed("settings/legal", {"schoolName": "Test School"})
    seed("fee_invoices/inv1", {"student_id": "s1", "total": 100, "discount": 0,
                               "late_fee": 0, "payable": 100, "paid": 0, "status": "PENDING"})
    seed("payments/pay1", {"student_id": "s1", "amount": 50, "date": "2026-12-01"})
    seed("payslips/ps1", {"staff_id": "staff1", "basic": 100, "allowances": 0,
                          "deductions": 0, "status": "pending"})
    seed("payslips/ps2", {"staff_id": "staff2", "basic": 100, "allowances": 0,
                          "deductions": 0, "status": "pending"})
    seed("staff/staff1", {"name": "Teacher One", "email": "teacher@test.school"})
    seed("marks/m1", {"student_id": "s1", "subject_id": "sub1", "class_id": "class1",
                      "exam_term": "first", "max_marks": 100, "marks_obtained": 80,
                      "published": True})
    seed("marks/m2", {"student_id": "s1", "subject_id": "sub1", "class_id": "class1",
                      "exam_term": "first", "max_marks": 100, "marks_obtained": 70,
                      "published": False})
    seed("threads/t1", {"name": "Chat", "participant_keys": ["teacher@test.school",
                        "admin@test.school"], "messages": []})
    seed("notifications/n1", {"recipient_uid": parent_uid, "title": "Hi", "read": False})
    seed("notifications/n2", {"recipient_uid": teacher_uid, "title": "Hi2", "read": False})
    seed("device_tokens/tok1", {"uid": parent_uid, "email": "parent@test.school",
                                "token": "x" * 30, "platform": "web"})
    seed("notification_preferences/" + parent_uid,
         {"uid": parent_uid, "email": "parent@test.school"})
    seed("iemis_profile/main", {"school_name": "Test", "updatedBy": "admin@test.school"})
    seed("social_accounts/acc1", {"token_encrypted": "secret"})
    seed("social_posts/post1", {"text": "hello", "status": "draft", "platforms": ["facebook"],
                                "media": [], "consent": {},
                                "created_by_uid": teacher_uid,
                                "created_by_email": "teacher@test.school",
                                "created_at": "2026-12-18"})
    seed("unknown_collection/u1", {"x": 1})
    # ---- extra seeds: scoping / email-keyed / claims / binding ----
    import datetime
    today = datetime.datetime.now(datetime.timezone.utc).date()
    def d(offset):
        return (today + datetime.timedelta(days=offset)).isoformat()
    seed("assignments/st_class2_sub1", {"type": "subject_teacher", "class_id": "class2",
                                        "subject_id": "sub1", "email": "teacher2@test.school"})
    seed("settings/notifications", {"sms_opt_out_phones": ["9841000000"]})
    seed("settings/notifications_private", {"sms_opt_out_phones": ["9841000000"]})
    seed("rooms/room1", {"block": "A", "room_number": "101", "capacity": 4,
                         "occupants": ["s1"]})
    seed("loans/loan1", {"book_id": "b1", "student_id": "s1"})
    seed("loans/loan2", {"book_id": "b1", "student_id": "s2"})
    seed("marks/m3", {"student_id": "s2", "subject_id": "sub1", "class_id": "class2",
                      "exam_term": "first", "max_marks": 100, "marks_obtained": 60,
                      "published": True})
    seed("marks/mSquat", {"student_id": "s2", "subject_id": "sub1", "class_id": "class1",
                          "exam_term": "first", "max_marks": 100, "marks_obtained": 10,
                          "published": False})
    seed(f"attendance/s1_{d(0)}", {"student_id": "s1", "class_id": "class1",
                                   "date": d(0), "status": "present"})
    seed(f"attendance/s2_{d(0)}", {"student_id": "s2", "class_id": "class2",
                                   "date": d(0), "status": "present"})
    seed(f"attendance/s1_{d(-30)}", {"student_id": "s1", "class_id": "class1",
                                     "date": d(-30), "status": "present"})
    seed("attendance_corrections/corr1",
         {"student_id": "s1", "class_id": "class1", "date": d(-1),
          "previous_status": "absent", "new_status": "present",
          "corrected_by": "teacher@test.school"})
    seed("attendance_corrections/corr2",
         {"student_id": "s2", "class_id": "class2", "date": d(-1),
          "previous_status": "absent", "new_status": "present",
          "corrected_by": "admin@test.school"})
    seed("notifications/nEmail", {"recipient_email": "parent@test.school",
                                  "title": "Fee", "read": False})
    # impersonators: token email is the victim's, record email is not
    imp_uid, imp = sign_up("parent@test.school", verified=False, uid_override="imp_uid")
    seed("users/imp_uid", {"email": "imp@test.school", "role": "Parent",
                           "student_ids": ["s2"]})
    imp2_uid, imp2 = sign_up("teacher@test.school", verified=False, uid_override="imp2_uid")
    seed("users/imp2_uid", {"email": "imp2@test.school", "role": "Teacher",
                            "staff_id": "staffX"})
    imp3_uid, imp3 = sign_up("parent@test.school", verified=True, uid_override="imp3_uid")
    seed("users/imp3_uid", {"email": "other@test.school", "role": "Parent",
                            "student_ids": ["s2"]})
    # custom-claim-only and claim-vs-demoted-record users
    claim_uid, claim = sign_up("claim@test.school", verified=True,
                               claims={"role": "Admin", "student_id": "s1",
                                       "staff_id": "staff1"})
    demoted_uid, demoted = sign_up("demoted@test.school", verified=True,
                                   claims={"role": "Admin"})
    seed(f"users/{demoted_uid}", {"email": "demoted@test.school", "role": "Student",
                                  "student_id": "s1"})
    # unverified but uid-provisioned parent (uid-keyed inbox must still work)
    unver2_uid, unver2 = sign_up("unver2@test.school", verified=False)
    seed(f"users/{unver2_uid}", {"email": "unver2@test.school", "role": "Parent",
                                 "student_ids": ["s1"]})
    seed("notifications/nUid", {"recipient_uid": unver2_uid, "title": "Hi",
                                "read": False})
    # duplicate uid+email copies of one teacher
    dup_uid, dup = sign_up("dup@test.school", verified=True)
    seed(f"users/{dup_uid}", {"email": "dup@test.school", "role": "Teacher"})
    seed("users/dup@test.school", {"email": "dup@test.school", "role": "Teacher"})

    # ---- unauthenticated ----
    for path in ["students/s1", "settings/school", "notifications/n1", "classes/class1"]:
        s, b = get(path)
        check(f"unauth GET {path} denied", False, s, b)
    s, b = patch("students/s3", {"name": "X", "class_id": "class1"})
    check("unauth write students denied", False, s, b)
    s, b = get("settings/legal")
    check("unauth GET settings/legal allowed (public legal pages)", True, s, b)
    s, b = patch("settings/legal", {"schoolName": "Hacked"})
    check("unauth write settings/legal denied", False, s, b)
    s, b = delete("settings/legal")
    check("unauth delete settings/legal denied", False, s, b)
    s, b = list_coll("students")
    check("unauth list students denied", False, s, b)

    # ---- unprovisioned ----
    for path in ["students/s1", "settings/school", "classes/class1"]:
        s, b = get(path, unprov)
        check(f"unprovisioned GET {path} denied", False, s, b)
    s, b = patch("settings/school", {"name": "Hacked"}, unprov)
    check("unprovisioned write settings denied", False, s, b)
    # cannot self-provision
    s, b = patch(f"users/{unprov_uid}", {"email": "unprov@test.school", "role": "Admin"}, unprov)
    check("unprovisioned self-provision Admin denied", False, s, b)

    # ---- admin ----
    s, b = get("students/s1", admin); check("admin read student", True, s, b)
    s, b = patch("students/s3", {"name": "New", "class_id": "class1"}, admin)
    check("admin write student", True, s, b)
    s, b = patch("settings/school", {"name": "Test School 2"}, admin)
    check("admin write settings", True, s, b)
    s, b = get("settings/admin_settings", admin); check("admin read admin_settings", True, s, b)
    s, b = patch("settings/legal", {"schoolName": "Test School", "privacyEmail": "privacy@test.school"}, admin)
    check("admin write settings/legal", True, s, b)
    s, b = get("iemis_profile/main", admin); check("admin read iemis", True, s, b)
    s, b = patch("iemis_profile/main", {"school_name": "Test", "updatedBy": "admin@test.school"}, admin)
    check("admin write iemis", True, s, b)
    s, b = patch("iemis_profile/main", {"school_name": "Test", "updatedBy": "admin@test.school",
                                        "password": "nope"}, admin)
    check("admin iemis password field denied", False, s, b)
    s, b = get("social_posts/post1", admin); check("admin read social_posts", True, s, b)
    s, b = get("social_accounts/acc1", admin)
    check("admin read social_accounts tokens denied (server-only)", False, s, b)
    s, b = patch("social_accounts/acc2", {"token_encrypted": "x"}, admin)
    check("admin write social_accounts denied", False, s, b)
    s, b = get("unknown_collection/u1", admin)
    check("admin unknown collection denied (deny-by-default)", False, s, b)

    # ---- teacher ----
    s, b = get("students/s1", teacher); check("teacher read student (staff roster)", True, s, b)
    s, b = get("classes/class1", teacher); check("teacher read class", True, s, b)
    s, b = patch("fee_invoices/invT", {"student_id": "s1", "total": 1, "discount": 0,
                                       "late_fee": 0, "payable": 1, "paid": 0,
                                       "status": "PENDING"}, teacher)
    check("teacher write fee_invoices denied", False, s, b)
    s, b = get("fee_invoices/inv1", teacher); check("teacher read fee_invoices denied", False, s, b)
    s, b = patch("payments/payT", {"student_id": "s1", "amount": 1, "date": "2026-12-01"}, teacher)
    check("teacher write payments denied", False, s, b)
    s, b = get("payslips/ps1", teacher); check("teacher read own payslip", True, s, b)
    s, b = get("payslips/ps2", teacher); check("teacher read other's payslip denied", False, s, b)
    # marks scoped: own subject/class allowed, other class denied
    s, b = create("marks", "mT1", {"student_id": "s1", "subject_id": "sub1",
                                   "class_id": "class1", "exam_term": "first",
                                   "max_marks": 100, "marks_obtained": 55}, teacher)
    check("teacher create mark own subject/class", True, s, b)
    s, b = create("marks", "mT2", {"student_id": "s2", "subject_id": "sub1",
                                   "class_id": "class2", "exam_term": "first",
                                   "max_marks": 100, "marks_obtained": 55}, teacher)
    check("teacher create mark other class denied", False, s, b)
    # notice create: class audience own class allowed; all-audience denied
    s, b = create("announcements", "aT1",
                  {"title": "Class notice", "audience": "class", "class_id": "class1",
                   "draft": False, "created_by_uid": teacher_uid,
                   "created_by_email": "teacher@test.school"}, teacher)
    check("teacher create class notice (own class)", True, s, b)
    s, b = create("announcements", "aT2",
                  {"title": "School notice", "audience": "all", "draft": False,
                   "created_by_uid": teacher_uid,
                   "created_by_email": "teacher@test.school"}, teacher)
    check("teacher create all-audience notice denied", False, s, b)
    # promotion: non-class-teacher denied; class teacher class_id-only allowed by design
    s, b = patch("students/s2", {"name": "Student Two", "class_id": "class3"}, teacher)
    check("teacher promote student of other class denied", False, s, b)
    s, b = patch("students/s1", {"name": "Student One", "class_id": "class9"}, teacher)
    check("class teacher promote own student (class_id only, by design)", True, s, b)
    seed("students/s1", {"name": "Student One", "class_id": "class1"})  # restore
    s, b = delete("students/s1", teacher); check("teacher hard-delete student denied", False, s, b)
    # student documents & identity fields
    docs = {"name": "Student One", "class_id": "class1",
            "birth_certificate_url": "https://res.cloudinary.com/demo/image/authenticated/bc.jpg",
            "guardian_citizenship_number": "12-34-56-78901",
            "guardian_citizenship_issue_place": "Kathmandu",
            "guardian_citizenship_issue_date": "2015-01-02",
            "guardian_photo_url": "https://res.cloudinary.com/demo/image/upload/g.jpg"}
    s, b = patch("students/s1", docs, teacher)
    check("class teacher save student documents", True, s, b)
    s, b = patch("students/s2", {**docs, "name": "Student Two", "class_id": "class2"}, teacher)
    check("teacher save documents for other class denied", False, s, b)
    s, b = patch("students/s1", {**docs, "citizenship_issue_date": "not-a-date"}, admin)
    check("admin invalid citizenship issue date denied", False, s, b)
    seed("students/s1", {"name": "Student One", "class_id": "class1"})  # restore
    s, b = get("settings/admin_settings", teacher)
    check("teacher read admin_settings denied", False, s, b)
    s, b = get("settings/legal", teacher)
    check("teacher read settings/legal allowed (public)", True, s, b)
    s, b = patch("settings/legal", {"schoolName": "Hacked"}, teacher)
    check("teacher write settings/legal denied", False, s, b)
    s, b = delete("settings/legal", teacher)
    check("teacher delete settings/legal denied", False, s, b)
    s, b = get("iemis_profile/main", teacher); check("teacher read iemis denied", False, s, b)

    # ---- parent ----
    s, b = get("students/s1", parent); check("parent read linked student", True, s, b)
    s, b = get("students/s2", parent); check("parent read other student denied", False, s, b)
    s, b = patch("students/s1", {"name": "Student One", "class_id": "class1",
                                  "birth_certificate_url": "https://example.com/x.jpg"}, parent)
    check("parent write student documents denied", False, s, b)
    s, b = list_coll("students", parent); check("parent list students denied", False, s, b)
    s, b = get("staff/staff1", parent); check("parent read staff denied", False, s, b)
    s, b = get("payslips/ps1", parent); check("parent read payslips denied", False, s, b)
    s, b = get("fee_invoices/inv1", parent); check("parent read linked invoice", True, s, b)
    s, b = get("marks/m1", parent); check("parent read published mark linked", True, s, b)
    s, b = get("marks/m2", parent); check("parent read unpublished mark denied", False, s, b)
    s, b = patch("students/s1", {"name": "Hacked", "class_id": "class1"}, parent)
    check("parent write student denied", False, s, b)

    # ---- student ----
    s, b = get("students/s1", student); check("student read own record", True, s, b)
    s, b = get("students/s2", student); check("student read other student denied", False, s, b)
    s, b = get("staff/staff1", student); check("student read staff denied", False, s, b)

    # ---- messenger ----
    s, b = get("threads/t1", teacher); check("thread participant read", True, s, b)
    s, b = get("threads/t1", teacher2); check("thread non-participant staff denied", False, s, b)
    s, b = get("threads/t1", parent); check("thread parent denied", False, s, b)
    # existence check: staff may probe a not-yet-created thread (404),
    # unauthenticated/parent callers get no existence oracle (403)
    s, b = get("threads/not_created_yet", teacher)
    check("thread existence probe staff (404=allowed)", True, 200 if s == 404 else s, b)
    s, b = get("threads/not_created_yet")
    check("thread existence probe unauth denied", False, s, b)
    s, b = get("threads/not_created_yet", parent)
    check("thread existence probe parent denied", False, s, b)
    s, b = list_coll("threads", teacher2)
    check("thread list non-participant denied/filtered", False, s, b)

    # ---- notification outbox ----
    def outbox(doc_id, category, kind, audience, token, email, uid):
        return create("notification_outbox", doc_id,
                      {"category": category, "status": "queued",
                       "created_by_uid": uid, "created_by_email": email,
                       "event": {"kind": kind, "audience": audience}}, token)
    s, b = outbox("o1", "broadcast", "broadcast", {"class_ids": ["class1"]},
                  teacher, "teacher@test.school", teacher_uid)
    check("teacher outbox class broadcast allowed", True, s, b)
    s, b = outbox("o2", "broadcast", "broadcast", {"roles": ["Parent"]},
                  teacher, "teacher@test.school", teacher_uid)
    check("teacher outbox role broadcast denied", False, s, b)
    s, b = outbox("o3", "broadcast", "fee_invoice", {"class_ids": ["class1"]},
                  teacher, "teacher@test.school", teacher_uid)
    check("outbox category/kind mismatch denied", False, s, b)
    s, b = outbox("o4", "fee", "fee_invoice", {"student_ids": ["s1"]},
                  teacher, "teacher@test.school", teacher_uid)
    check("teacher outbox fee event denied", False, s, b)
    s, b = create("notification_outbox", "o5",
                  {"category": "broadcast", "status": "queued",
                   "created_by_uid": teacher_uid,
                   "created_by_email": "teacher@test.school",
                   "event": "not-a-map"}, teacher)
    check("outbox malformed event denied", False, s, b)
    s, b = create("notification_outbox", "o6",
                  {"category": "broadcast", "status": "sent",
                   "created_by_uid": admin_uid,
                   "created_by_email": "admin@test.school",
                   "event": {"kind": "broadcast", "audience": {"roles": ["Parent"]}}}, admin)
    check("outbox pre-set sent status denied", False, s, b)
    s, b = outbox("o7", "broadcast", "broadcast", {"roles": ["Parent"]},
                  admin, "admin@test.school", admin_uid)
    check("admin outbox role broadcast allowed", True, s, b)
    s, b = outbox("o8", "attendance", "attendance_absent", {"student_ids": ["s1"]},
                  parent, "parent@test.school", parent_uid)
    check("parent outbox create denied", False, s, b)

    # ---- notifications inbox ----
    s, b = get("notifications/n1", parent); check("inbox read own", True, s, b)
    s, b = get("notifications/n2", parent); check("inbox read other's denied", False, s, b)
    s, b = patch("notifications/n1", {"recipient_uid": parent_uid, "title": "Hi",
                                      "read": True}, parent)
    check("inbox flip read own", True, s, b)
    s, b = patch("notifications/n1", {"recipient_uid": parent_uid, "title": "Forged",
                                      "read": True}, parent)
    check("inbox edit title denied", False, s, b)
    s, b = create("notifications", "nForged",
                  {"recipient_uid": parent_uid, "title": "Forged", "read": False}, parent)
    check("inbox create forgery denied (parent)", False, s, b)
    s, b = create("notifications", "nForged2",
                  {"recipient_uid": parent_uid, "title": "Forged", "read": False}, admin)
    check("inbox create forgery denied (admin client)", False, s, b)
    s, b = patch("notification_deliveries/d1", {"status": "sent"}, admin)
    check("delivery log forge denied", False, s, b)

    # ---- device tokens / preferences ----
    s, b = get("device_tokens/tok1", parent); check("device token read own", True, s, b)
    s, b = get("device_tokens/tok1", teacher); check("device token read other's denied", False, s, b)
    s, b = create("device_tokens", "tokForged",
                  {"uid": parent_uid, "email": "parent@test.school",
                   "token": "y" * 30, "platform": "web"}, teacher)
    check("device token claim other's denied", False, s, b)
    s, b = get(f"notification_preferences/{parent_uid}", parent)
    check("preferences read own", True, s, b)
    s, b = get(f"notification_preferences/{parent_uid}", teacher)
    check("preferences read other's denied", False, s, b)

    # ---- legacy email-keyed ----
    s, b = get("classes/class1", legacy)
    check("legacy email-keyed verified teacher identity works", True, s, b)
    s, b = get("students/s1", legacy)
    check("legacy teacher without assignment read student denied (scoped)", False, s, b)
    s, b = get("payslips/ps1", legacy)
    check("legacy teacher read other's payslip denied (staff9)", False, s, b)
    s, b = get("students/s1", unver)
    check("legacy email-keyed UNVERIFIED admin denied", False, s, b)
    s, b = get("settings/admin_settings", unver)
    check("unverified legacy admin_settings denied", False, s, b)

    # ---- teacher read scoping (X-27fe3ecf9e / F-e9674f4d4d) ----
    s, b = get("students/s2", teacher); check("class teacher read other-class student denied", False, s, b)
    s, b = get("students/s2", teacher2); check("subject-only teacher read roster student denied", False, s, b)
    s, b = list_coll("students", teacher); check("teacher unscoped list students denied", False, s, b)
    s, b = run_query("students", [("class_id", "class1")], teacher)
    check("class teacher query students own class", True, s, b)
    s, b = run_query("students", [("class_id", "class2")], teacher)
    check("class teacher query students other class denied", False, s, b)
    s, b = get("marks/m3", teacher); check("teacher read other-class mark denied", False, s, b)
    s, b = get("marks/m3", teacher2); check("subject teacher read own subject/class mark", True, s, b)
    s, b = get("marks/m1", teacher2); check("subject teacher read other class mark denied", False, s, b)
    s, b = list_coll("marks", teacher); check("teacher unscoped list marks denied", False, s, b)
    s, b = run_query("marks", [("class_id", "class1"), ("subject_id", "sub1")], teacher)
    check("teacher query marks own class+subject", True, s, b)
    s, b = run_query("marks", [("class_id", "class2"), ("subject_id", "sub1")], teacher)
    check("teacher query marks other class denied", False, s, b)
    s, b = run_query("marks", [("class_id", "class2"), ("subject_id", "sub1")], teacher2)
    check("subject teacher query marks own pair", True, s, b)
    s, b = run_query("marks", [("student_id", "s1"), ("published", True)], parent)
    check("parent query linked published marks", True, s, b)
    s, b = get(f"attendance/s1_{d(0)}", teacher); check("class teacher read own attendance", True, s, b)
    s, b = get(f"attendance/s2_{d(0)}", teacher); check("teacher read other-class attendance denied", False, s, b)
    s, b = get(f"attendance/s1_{d(0)}", parent); check("parent read linked attendance", True, s, b)
    s, b = list_coll("attendance", teacher); check("teacher unscoped list attendance denied", False, s, b)
    s, b = run_query("attendance", [("class_id", "class1"), ("date", d(0))], teacher)
    check("class teacher query attendance own class+date", True, s, b)
    s, b = run_query("attendance", [("class_id", "class2"), ("date", d(0))], teacher)
    check("teacher query attendance other class denied", False, s, b)
    s, b = get("rooms/room1", teacher); check("teacher read rooms denied (admin only)", False, s, b)
    s, b = get("rooms/room1", admin); check("admin read rooms", True, s, b)
    s, b = get("loans/loan1", teacher); check("teacher read loans denied (admin/linked)", False, s, b)
    s, b = get("loans/loan1", parent); check("parent read linked loan", True, s, b)
    s, b = get("loans/loan2", parent); check("parent read other loan denied", False, s, b)
    s, b = get("attendance_corrections/corr1", teacher); check("class teacher read own corrections", True, s, b)
    s, b = get("attendance_corrections/corr2", teacher); check("teacher read other corrections denied", False, s, b)
    s, b = list_coll("attendance_corrections", teacher); check("teacher unscoped list corrections denied", False, s, b)
    s, b = run_query("attendance_corrections", [("class_id", "class1")], teacher)
    check("class teacher query corrections own class", True, s, b)
    s, b = get("assignments/ct_class1", teacher); check("teacher read own assignment", True, s, b)
    s, b = get("assignments/st_class2_sub1", teacher); check("teacher read other's assignment denied", False, s, b)
    s, b = run_query("assignments", [("email", "teacher@test.school")], teacher)
    check("teacher query own assignments", True, s, b)
    s, b = list_coll("assignments", teacher); check("teacher unscoped list assignments denied", False, s, b)
    s, b = list_coll("assignments", admin); check("admin list assignments", True, s, b)

    # ---- settings/notifications privacy (F-8b653ee5b4) ----
    for label, tok in [("teacher", teacher), ("parent", parent), ("student", student)]:
        s, b = get("settings/notifications", tok)
        check(f"{label} read settings/notifications denied", False, s, b)
        s, b = get("settings/notifications_private", tok)
        check(f"{label} read settings/notifications_private denied", False, s, b)
    s, b = get("settings/notifications", admin); check("admin read settings/notifications", True, s, b)
    s, b = get("settings/notifications_private", admin); check("admin read notifications_private", True, s, b)
    s, b = get("settings/school", parent); check("parent read settings/school (provisioned)", True, s, b)

    # ---- student<->class binding + attendance window ----
    s, b = create("marks", "mBind", {"student_id": "s2", "subject_id": "sub1",
                                     "class_id": "class1", "exam_term": "first",
                                     "max_marks": 100, "marks_obtained": 55}, teacher)
    check("teacher create mark for other class's student denied (binding)", False, s, b)
    s, b = create("marks", "mBindAdmin", {"student_id": "s2", "subject_id": "sub1",
                                          "class_id": "class1", "exam_term": "first",
                                          "max_marks": 100, "marks_obtained": 55}, admin)
    check("admin create mismatched mark denied (binding)", False, s, b)
    s, b = patch("marks/mSquat", {"student_id": "s2", "subject_id": "sub1",
                                  "class_id": "class1", "exam_term": "first",
                                  "max_marks": 100, "marks_obtained": 99,
                                  "published": False}, teacher)
    check("teacher update squatted mismatched mark denied (binding)", False, s, b)
    s, b = patch("marks/mSquat", {"student_id": "s2", "subject_id": "sub1",
                                  "class_id": "class1", "exam_term": "first",
                                  "max_marks": 100, "marks_obtained": 99,
                                  "published": False}, admin)
    check("admin update legacy mismatched mark allowed (historical fix)", True, s, b)
    s, b = patch("marks/m1", {"student_id": "s1", "subject_id": "sub1",
                              "class_id": "class1", "exam_term": "first",
                              "max_marks": 100, "marks_obtained": 81,
                              "published": True}, teacher)
    check("teacher update own class/subject mark", True, s, b)
    s, b = create("attendance", f"s2_{d(-1)}",
                  {"student_id": "s2", "class_id": "class1", "date": d(-1),
                   "status": "absent"}, teacher)
    check("teacher create attendance for other class's student denied", False, s, b)
    s, b = create("attendance", f"s1_{d(-30)}x",
                  {"student_id": "s1", "class_id": "class1", "date": d(-30),
                   "status": "absent"}, teacher)
    check("teacher create old attendance denied (window/id)", False, s, b)
    s, b = create("attendance", f"s1_{d(10)}",
                  {"student_id": "s1", "class_id": "class1", "date": d(10),
                   "status": "present"}, teacher)
    check("teacher create future attendance denied (window)", False, s, b)
    s, b = create("attendance", f"s1_{d(-1)}",
                  {"student_id": "s1", "class_id": "class1", "date": d(-1),
                   "status": "late"}, teacher)
    check("class teacher create recent attendance own class", True, s, b)
    s, b = create("attendance", f"s2_{d(-30)}",
                  {"student_id": "s2", "class_id": "class2", "date": d(-30),
                   "status": "present"}, admin)
    check("admin create old attendance allowed (unrestricted date)", True, s, b)
    s, b = patch(f"attendance/s1_{d(0)}",
                 {"student_id": "s1", "class_id": "class1", "date": d(0),
                  "status": "late"}, teacher)
    check("class teacher update today's attendance", True, s, b)
    s, b = patch(f"attendance/s1_{d(-30)}",
                 {"student_id": "s1", "class_id": "class1", "date": d(-30),
                  "status": "absent"}, teacher)
    check("teacher rewrite old attendance denied (window)", False, s, b)
    s, b = patch(f"attendance/s1_{d(-30)}",
                 {"student_id": "s1", "class_id": "class1", "date": d(-30),
                  "status": "absent"}, admin)
    check("admin rewrite old attendance allowed", True, s, b)

    # ---- email impersonation (X-505f72c058) ----
    s, b = get("notifications/nEmail", parent); check("parent read email-addressed inbox (verified+record)", True, s, b)
    s, b = get("notifications/nEmail", imp); check("unverified email-change read victim inbox denied", False, s, b)
    s, b = get("notifications/nEmail", imp3); check("verified but record-mismatch read victim inbox denied", False, s, b)
    s, b = get("threads/t1", imp2); check("unverified email-change join victim thread denied", False, s, b)
    s, b = create("device_tokens", "tokImp",
                  {"uid": imp2_uid, "email": "teacher@test.school",
                   "token": "z" * 30, "platform": "web"}, imp2)
    check("impersonator register device token under victim email denied", False, s, b)
    s, b = patch(f"notification_preferences/{imp2_uid}",
                 {"uid": imp2_uid, "email": "teacher@test.school"}, imp2)
    check("impersonator write prefs under victim email denied", False, s, b)
    s, b = create("device_tokens", "tokParent2",
                  {"uid": parent_uid, "email": "parent@test.school",
                   "token": "y" * 30, "platform": "web"}, parent)
    check("verified parent register own device token", True, s, b)
    s, b = patch(f"notification_preferences/{parent_uid}",
                 {"uid": parent_uid, "email": "parent@test.school"}, parent)
    check("verified parent write own prefs", True, s, b)
    s, b = get("notifications/nUid", unver2); check("unverified uid-provisioned read uid inbox", True, s, b)
    s, b = create("device_tokens", "tokUnver2",
                  {"uid": unver2_uid, "email": "unver2@test.school",
                   "token": "w" * 30, "platform": "web"}, unver2)
    check("unverified register device token denied (verify email first)", False, s, b)

    # ---- custom claims grant nothing (X-eeaa15f1a8) ----
    s, b = get("students/s1", claim); check("claim-only Admin read student denied", False, s, b)
    s, b = get("settings/admin_settings", claim); check("claim-only Admin read settings denied", False, s, b)
    s, b = get("payslips/ps1", claim); check("claim-only staff_id read payslip denied", False, s, b)
    s, b = get("settings/admin_settings", demoted); check("demoted record + Admin claim denied", False, s, b)
    s, b = get("students/s2", demoted); check("demoted record + Admin claim other student denied", False, s, b)
    s, b = get("students/s1", demoted); check("demoted record linked student still works", True, s, b)

    # ---- duplicate copies: deleting all copies revokes (X-1bcf6f86ea) ----
    s, b = get("classes/class1", dup); check("duplicate-copy teacher identity works", True, s, b)
    s, b = delete(f"users/{dup_uid}", admin); check("admin delete uid copy", True, s, b)
    s, b = delete("users/dup@test.school", admin); check("admin delete email copy", True, s, b)
    s, b = get("classes/class1", dup); check("deleted duplicate identity fully revoked", False, s, b)

    # ---- deny by default, all roles ----
    for label, tok in [("teacher", teacher), ("parent", parent), ("student", student)]:
        s, b = get("unknown_collection/u1", tok)
        check(f"{label} unknown collection denied", False, s, b)
        s, b = patch("unknown_collection/u2", {"x": 1}, tok)
        check(f"{label} unknown collection write denied", False, s, b)

    # ---- reel-hardening: provisioning, doc URLs, salary split ----
    seed("students/sEmail", {"name": "Email Kid", "class_id": "class9",
                             "email": "unprov@test.school"})
    s, b = get("students/sEmail", unprov)
    check("unprovisioned verified-email student read denied", False, s, b)
    seed("students/sEmail2", {"name": "Email Kid2", "class_id": "class9",
                              "email": "parent@test.school"})
    s, b = get("students/sEmail2", parent)
    check("provisioned verified-email student read allowed", True, s, b)
    s, b = patch("students/sBadUrl", {"name": "X", "class_id": "class1",
                                      "birth_certificate_url": "javascript:alert(1)"}, admin)
    check("admin write javascript: document URL denied", False, s, b)
    s, b = patch("students/sBadUrl2", {"name": "X", "class_id": "class1",
                                       "photo_url": "https://evil.example/x.png"}, admin)
    check("admin write non-Cloudinary photo URL denied", False, s, b)
    s, b = patch("students/sGoodUrl", {"name": "X", "class_id": "class1",
                                       "photo_url": "https://res.cloudinary.com/demo/image/upload/x.png"}, admin)
    check("admin write Cloudinary photo URL allowed", True, s, b)
    s, b = patch("staff/staffSal", {"name": "Sal", "basic_salary": 50000}, admin)
    check("salary field on staff doc denied", False, s, b)
    seed("staff_payroll/staff1", {"staff_id": "staff1", "basic_salary": 50000})
    seed("staff_payroll/staff2", {"staff_id": "staff2", "basic_salary": 60000})
    s, b = get("staff_payroll/staff1", teacher)
    check("teacher read own payroll allowed", True, s, b)
    s, b = get("staff_payroll/staff2", teacher)
    check("teacher read colleague payroll denied", False, s, b)
    s, b = list_coll("staff_payroll", teacher)
    check("teacher list payroll denied", False, s, b)
    s, b = get("staff_payroll/staff2", admin)
    check("admin read payroll allowed", True, s, b)
    s, b = patch("staff_payroll/staff1", {"staff_id": "staff1", "basic_salary": -5}, admin)
    check("negative salary denied", False, s, b)


    # ---- merged checklist: scoping, audit log, data requests, terms ----
    seed("notifications/nLegacy", {"title": "Old notice", "read": False})
    s, b = get("notifications/nLegacy", parent)
    check("legacy recipient-less notification parent read denied", False, s, b)
    s, b = delete("notifications/nLegacy", parent)
    check("legacy recipient-less notification parent delete denied", False, s, b)
    s, b = get("notifications/nLegacy", admin)
    check("legacy recipient-less notification admin read allowed", True, s, b)
    seed("mark_revisions/rev1", {"mark_id": "m1", "student_id": "s1",
         "subject_id": "sub1", "class_id": "class1",
         "changed_by": "admin@test.school"})
    seed("mark_revisions/rev2", {"mark_id": "m3", "student_id": "s2",
         "subject_id": "sub1", "class_id": "class2",
         "changed_by": "admin@test.school"})
    s, b = get("mark_revisions/rev1", teacher)
    check("teacher read own-class mark revision allowed", True, s, b)
    s, b = get("mark_revisions/rev2", teacher)
    check("teacher read other-class mark revision denied", False, s, b)
    seed("promotion_history/ph1", {"student_id": "s1", "from_class_id": "class1",
         "to_class_id": "class2", "promoted_by": "admin@test.school"})
    seed("promotion_history/ph2", {"student_id": "s2", "from_class_id": "class2",
         "to_class_id": "class3", "promoted_by": "admin@test.school"})
    s, b = get("promotion_history/ph1", teacher)
    check("class teacher read own promotion history allowed", True, s, b)
    s, b = get("promotion_history/ph2", teacher)
    check("teacher read other-class promotion history denied", False, s, b)
    s, b = create("audit_logs", "al1", {"action": "user_role_changed",
                  "target": "x", "actor": "admin@test.school",
                  "created_at": "2026-12-25"}, admin)
    check("admin append audit log allowed", True, s, b)
    s, b = create("audit_logs", "al2", {"action": "x",
                  "actor": "teacher@test.school"}, teacher)
    check("teacher append audit log denied", False, s, b)
    s, b = create("audit_logs", "al3", {"action": "x",
                  "actor": "someone-else@test.school"}, admin)
    check("audit log forged actor denied", False, s, b)
    s, b = get("audit_logs/al1", teacher)
    check("teacher read audit log denied", False, s, b)
    s, b = create("data_requests", "dr1", {"type": "deletion",
                  "message": "Please delete my data",
                  "requester_email": "parent@test.school",
                  "requester_uid": parent_uid, "status": "pending",
                  "created_at": "2026-12-25"}, parent)
    check("parent file own data request allowed", True, s, b)
    s, b = create("data_requests", "dr2", {"type": "deletion",
                  "message": "Forged request",
                  "requester_email": "teacher@test.school",
                  "requester_uid": parent_uid, "status": "pending"}, parent)
    check("data request for someone else denied", False, s, b)
    s, b = get("data_requests/dr1", teacher)
    check("teacher read parent data request denied", False, s, b)
    s, b = get("data_requests/dr1", parent)
    check("requester read own data request allowed", True, s, b)
    s, b = get("data_requests/dr1", imp)
    check("unverified email impersonator read data request denied", False, s, b)
    seed("mark_revisions/rev3", {"mark_id": "m9", "student_id": "s2",
         "subject_id": "sub1", "class_id": "class2",
         "changed_by": "teacher@test.school"})
    s, b = get("mark_revisions/rev3", teacher)
    check("verified author read own mark revision allowed", True, s, b)
    s, b = get("mark_revisions/rev3", imp2)
    check("unverified email impersonator read mark revision denied", False, s, b)
    s, b = patch("data_requests/dr1", {"type": "deletion",
                 "message": "Please delete my data",
                 "requester_email": "parent@test.school",
                 "requester_uid": parent_uid, "status": "completed",
                 "created_at": "2026-12-25"}, admin)
    check("admin update data request status allowed", True, s, b)
    s, b = patch(f"users/{parent_uid}", {"email": "parent@test.school",
                 "role": "Parent", "student_ids": ["s1"],
                 "terms_version": "2.1",
                 "terms_accepted_at": "2026-12-25"}, parent)
    check("user stamp own terms acceptance allowed", True, s, b)
    s, b = patch(f"users/{parent_uid}", {"email": "parent@test.school",
                 "role": "Admin", "student_ids": ["s1"],
                 "terms_version": "2.1",
                 "terms_accepted_at": "2026-12-25"}, parent)
    check("user self-promote via terms update denied", False, s, b)
    # Acceptance is immutable per version: rewriting the timestamp for the
    # same version is denied, accepting a new version is allowed.
    s, b = patch(f"users/{parent_uid}", {"email": "parent@test.school",
                 "role": "Parent", "student_ids": ["s1"],
                 "terms_version": "2.1",
                 "terms_accepted_at": "2026-12-26"}, parent)
    check("user re-stamp same terms version denied", False, s, b)
    s, b = patch(f"users/{parent_uid}", {"email": "parent@test.school",
                 "role": "Parent", "student_ids": ["s1"],
                 "terms_version": "2.2",
                 "terms_accepted_at": "2026-12-26"}, parent)
    check("user accept new terms version allowed", True, s, b)
    # Nobody may stamp acceptance on someone else's record.
    s, b = patch(f"users/{parent_uid}", {"email": "parent@test.school",
                 "role": "Parent", "student_ids": ["s1"],
                 "terms_version": "9.9",
                 "terms_accepted_at": "2026-12-26"}, teacher)
    check("teacher stamp parent terms acceptance denied", False, s, b)
    # Regression (live 2026-12-25): the bootstrap admin record carries a
    # legacy "status" field; validUser() must not reject its updates.
    legacy_admin_uid, legacy_admin = sign_up("legacyadmin@test.school",
                                             verified=True)
    seed(f"users/{legacy_admin_uid}",
         {"email": "legacyadmin@test.school", "role": "Admin",
          "name": "Legacy Admin", "status": "active"})
    s, b = patch(f"users/{legacy_admin_uid}",
                 {"email": "legacyadmin@test.school", "role": "Admin",
                  "name": "Legacy Admin", "status": "active",
                  "terms_version": "2.1",
                  "terms_accepted_at": "2026-12-25"}, legacy_admin)
    check("admin with legacy status field stamp terms allowed", True, s, b)
    # ...but a non-admin may not use the terms branch to change status.
    s, b = patch(f"users/{parent_uid}", {"email": "parent@test.school",
                 "role": "Parent", "student_ids": ["s1"],
                 "status": "active", "terms_version": "2.3",
                 "terms_accepted_at": "2026-12-26"}, parent)
    check("user change own status via terms update denied", False, s, b)
    s, b = patch("students/sConsent", {"name": "Consent Kid",
                 "class_id": "class1",
                 "guardian_consent": {"photo_internal": True,
                                      "photo_public": False, "sms": True,
                                      "recorded_by": "admin@test.school",
                                      "recorded_at": "2026-12-25"}}, admin)
    check("student with guardian consent record allowed", True, s, b)

    failed = [r for r in results if not r[0]]
    print(f"\n{len(results) - len(failed)}/{len(results)} passed")
    if failed:
        print("FAILURES:")
        for _, name, status in failed:
            print(f"  - {name} (HTTP {status})")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())

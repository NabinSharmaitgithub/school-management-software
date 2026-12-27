"use client";

/**
 * Orbit Cards Hero — integrated from Nabin's supplied prompt.txt
 * (shadcn-style component, Mindly demo) and adapted to Academix:
 * real modules on the ring, the dashboard at the centre instead of the
 * stock head, sign-in as the primary action (accounts are provisioned
 * by the school; no public registration), truthful corner captions,
 * navy/teal identity in the icon chips. Geometry, typography
 * (Newsreader + Inter, inlined OFL fonts), entrance/float/pulse motion
 * and the curved-panel ring engine are the supplied design's.
 *
 * Placed in components/ui per the supplied integration prompt and this
 * repo's shadcn layout. Desktop renders the fixed 1440x981 stage
 * scaled to width; phones get a readable stacked variant with the same
 * circling ring at phone scale instead of a shrunken stage. prefers-reduced-motion stills the ring and motion.
 */
import { useLayoutEffect, useRef, type CSSProperties } from "react";
import Link from "next/link";
import { GraduationCap, Users, CalendarCheck, Wallet, FileBarChart } from "lucide-react";

const FONTS = `@font-face{font-family:"Orbit Inter";font-style:normal;font-display:swap;font-weight:400 600;src:url(/fonts/orbit-inter.woff2) format("woff2")}
@font-face{font-family:"Orbit Newsreader";font-style:normal;font-display:swap;font-weight:500;src:url(/fonts/orbit-newsreader.woff2) format("woff2")}
@font-face{font-family:"Orbit Newsreader";font-style:italic;font-display:swap;font-weight:400;src:url(/fonts/orbit-newsreader-italic.woff2) format("woff2")}
`;

// Proper image for each feature on the ring, same-origin. Students,
 // Attendance, Fees, Exams, Reports, IEMIS-format, Guardians and Analytics
 // use the feature's own Academix screen; Timetable, Transport, Hostel and
 // Social Media use matching illustrations in the landing palette.
const IMG = {
  centre: "/cinematic/08-digital-reveal-poster.webp",
  centreMobile: "/landing/dashboard-mobile.webp",
  students: "/landing/feature-students.webp",
  attendance: "/landing/feature-attendance.webp",
  fees: "/landing/feature-fees.webp",
  exams: "/landing/feature-exams.webp",
  reports: "/landing/feature-reports.webp",
  iemis: "/landing/feature-iemis.webp",
  timetable: "/landing/feature-timetable.webp",
  transport: "/landing/feature-transport.webp",
  hostel: "/landing/feature-hostel.webp",
  social: "/landing/feature-social.webp",
  library: "/landing/feature-library.webp",
  communication: "/landing/feature-communication.webp",
  guardians: "/landing/feature-guardians.webp",
  analytics: "/landing/feature-analytics.webp",
};

const CSS = `/* Hallmark · v2.0.0 · custom direction (Nabin-supplied Orbit Cards Hero, adapted to Academix) · genre: modern-minimal/editorial · signature: rotating 3D ring of real module cards around the dashboard · material: cream stage, Newsreader + Inter from the supplied file, navy/teal identity woven into icon chips · no invented metrics, people or testimonials */
/* critique: P5 H5 E4 S5 R5 V4 · waive: 38i (supplied design sets the whole second headline line in italic, not one word) · waive: 44b (orbit stage is the hero; headline, sub and both CTAs sit above the fold at 1280x800) · waive: 26a/26b (focus-visible ring is in the component CSS token block; sloplint does not parse the template string; no disabled controls exist) */
:where(.oh *){box-sizing:border-box;margin:0;padding:0}
.oh{--oh-cream:#fbfaf7;--oh-ink:#121212;--oh-body:#1b1b1b;--oh-muted:#8b8a87;--oh-faint:#7d7c79;--oh-line:#ebe9e4;--oh-line2:#ecebe7;--oh-card:#fdfdfc;--oh-navy:#0f172a;--oh-teal:#14b8a6;--oh-teal-deep:#0f766e;--oh-sky:#38bdf8;--oh-black:#141414;--oh-serif:"Orbit Newsreader",Newsreader,Georgia,serif;--oh-sans:"Orbit Inter",Inter,system-ui,sans-serif;position:relative;width:100%;height:calc(981px * var(--oh-s,1));overflow:hidden;background:var(--oh-cream);overflow-x:clip}
.oh .oh-stage{position:absolute;left:0;top:0;width:1440px;height:981px;transform:scale(var(--oh-s,1));transform-origin:0 0;font-family:var(--oh-sans);color:var(--oh-ink);-webkit-font-smoothing:antialiased;line-height:normal;letter-spacing:normal;text-align:left;font-weight:400}
.oh a{color:inherit;text-decoration:none}
.oh a:focus-visible,.oh button:focus-visible{outline:2px solid var(--oh-teal-deep);outline-offset:3px;border-radius:6px}
.oh .abs{position:absolute}
.oh .logo{left:84px;top:30px;font-size:22px;font-weight:600;letter-spacing:-.035em;line-height:28px;display:flex;align-items:center;gap:9px}
.oh .logo .mark{width:32px;height:32px;border-radius:10px;background:var(--oh-teal);color:#04201d;display:grid;place-items:center}
.oh .logo .mark svg{width:19px;height:19px}
.oh .menu{left:520px;top:26px;width:397px;height:38px;border-radius:19px;background:var(--oh-cream);box-shadow:inset 0 0 0 1px var(--oh-line),0 1px 2px rgba(0,0,0,.03);display:flex;align-items:center;padding:0 4px}
.oh .menu a{height:30px;padding:0;border-radius:15px;display:grid;place-items:center;font-size:13.4px;font-weight:500;color:var(--oh-body);letter-spacing:-.01em;transition:background .25s}
.oh .menu a:hover{background:#f1efea}
.oh .menu a:nth-child(1){width:82px}.oh .menu a:nth-child(2){width:107px}.oh .menu a:nth-child(3){width:120px}.oh .menu a:nth-child(4){width:67px}
.oh .menu a.on{background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.06),0 4px 10px -4px rgba(0,0,0,.08)}
.oh .app{left:1224px;top:26px;width:133px;height:38px;border-radius:19px;background:var(--oh-navy);color:#fff;display:flex;align-items:center;justify-content:center;gap:7px;font-size:13.5px;font-weight:500;letter-spacing:-.01em}
.oh .app svg,.oh .btn svg{width:12px;height:12px;transition:transform .3s cubic-bezier(.3,1.4,.5,1)}
.oh .app:hover svg{transform:translate(2px,-2px)}
.oh .h1{left:0;right:0;top:131px;text-align:center;font-family:var(--oh-serif);color:var(--oh-ink)}
.oh .h1 .l1{display:block;font-weight:500;font-size:101.8px;line-height:88px;font-variation-settings:'opsz' 72;letter-spacing:-.077em;word-spacing:.09em;transform:translateX(-4.5px) scaleX(.935)}
.oh .h1 .l2{display:block;font-style:italic;font-weight:400;font-size:98.4px;line-height:88px;font-variation-settings:'opsz' 72;letter-spacing:-.072em;word-spacing:.09em;transform:translateX(2.5px) scaleX(.987)}
.oh .sub{left:0;right:0;top:325px;text-align:center;font-size:16.5px;line-height:21.5px;color:var(--oh-muted);letter-spacing:-.01em}
.oh .btn{top:392px;height:48px;border-radius:24px;display:flex;align-items:center;justify-content:center;gap:10px;font-size:15.5px;font-weight:500;letter-spacing:-.015em;cursor:pointer}
.oh .go{left:541px;width:180px;background:var(--oh-black);color:#fff;box-shadow:0 10px 24px -12px rgba(0,0,0,.5)}
.oh .go:hover svg{transform:translateX(3px)}
.oh .watch{left:736px;width:196px;background:#fdfcfa;box-shadow:inset 0 0 0 1px var(--oh-line2),0 6px 18px -12px rgba(0,0,0,.18)}
.oh .watch i{width:21px;height:21px;border-radius:50%;background:var(--oh-black);display:grid;place-items:center}
.oh .watch i svg{width:8px;height:8px;margin-left:1.5px}
.oh .scene{left:0;top:0;width:1440px;height:981px;perspective:1980px;perspective-origin:907px 747px;pointer-events:none}
.oh .world{position:absolute;inset:0;transform-style:preserve-3d}
.oh .centre{position:absolute;left:445px;top:500px;width:550px;transform:translateZ(0)}
.oh .centre .frame{border-radius:22px;overflow:hidden;background:var(--oh-navy);box-shadow:0 30px 60px -28px rgba(15,23,42,.45),0 0 0 1px rgba(15,23,42,.12);transform:rotate(-1.2deg)}
.oh .centre img{display:block;width:100%;height:310px;object-fit:cover}
.oh .centre .cap{display:flex;align-items:center;gap:8px;padding:11px 16px;color:#e2e8f0;font-size:13px;font-weight:500;letter-spacing:-.01em;background:var(--oh-navy)}
.oh .centre .cap b{color:#fff;font-weight:600}
.oh .centre .cap .dot{width:8px;height:8px;border-radius:50%;background:var(--oh-teal)}
.oh .ringwrap{position:absolute;left:729px;top:689px;width:0;height:0;transform-style:preserve-3d}
.oh .orb{position:absolute;left:0;top:0;transform-style:preserve-3d;transform:rotateX(15.7deg) rotateZ(-2.8deg)}
.oh .spin,.oh .pnl{position:absolute;left:0;top:0;transform-style:preserve-3d}
.oh .path{position:absolute;border-radius:50%;box-shadow:inset 0 0 0 1px rgba(30,30,30,.15);clip-path:inset(0 0 50% 0)}
.oh .st{position:absolute;overflow:hidden;transition:opacity .5s}
.oh .pn{position:absolute;left:0;top:0;border-radius:14px;overflow:hidden}
.oh .pn.glass{background:linear-gradient(100deg,#efefed,#f8f8f7 42%,#e3e3e1);box-shadow:inset 0 0 0 1px #fff,inset 0 -14px 24px rgba(0,0,0,.04)}
.oh .pn.tile{background:#e8e6e1 center/cover no-repeat;box-shadow:inset 0 0 0 2px rgba(255,255,255,.6)}
.oh .pn.tile .tag{position:absolute;left:12px;bottom:10px;background:rgba(15,23,42,.88);color:#fff;font-size:12.5px;font-weight:600;letter-spacing:-.01em;padding:4px 11px;border-radius:999px}
.oh .pn.glass{background-size:cover;background-position:center right}
.oh .pn.drk{background:linear-gradient(90deg,#0f172a,#33506e 65%,#7dd3d8)}
.oh .pn .ct{position:absolute;inset:0;transition:opacity .35s}
.oh .bk .pn .ct{opacity:0}
.oh .bk .pn,.oh .bk .pn.tile,.oh .bk .pn.drk{background:#ebebe9!important;box-shadow:none}
.oh .bk .pn .tag{opacity:0}
.oh .pn i{position:absolute;left:20px;top:50%;width:27px;height:27px;margin-top:-13.5px;border-radius:8px;display:grid;place-items:center;box-shadow:inset 0 1px 0 rgba(255,255,255,.55);color:#0b2b28}
.oh .pn i svg{width:14px;height:14px}
.oh .pn b{position:absolute;left:58px;font-size:19.5px;font-weight:500;letter-spacing:-.025em;color:#191919;line-height:20px}
.oh .pn small{position:absolute;left:58px;font-size:10.4px;color:var(--oh-faint);letter-spacing:-.005em;white-space:nowrap}
.oh .ic-t{background:linear-gradient(150deg,#99f6e4,#14b8a6)}.oh .ic-n{background:linear-gradient(150deg,#b9d4ff,#2563eb);color:#fff}.oh .ic-s{background:linear-gradient(150deg,#bae6fd,#38bdf8)}.oh .ic-a{background:linear-gradient(150deg,#fde68a,#f59e0b)}.oh .ic-r{background:linear-gradient(150deg,#fecdd3,#f43f5e);color:#fff}.oh .ic-v{background:linear-gradient(150deg,#ddd6fe,#8b5cf6);color:#fff}
.oh .lines{left:0;top:0;width:1440px;height:981px;pointer-events:none;overflow:visible}
.oh .lines path{fill:none;stroke:#cfcdc8;stroke-width:1.1}
.oh .lines .pulse{stroke:#8f8d88;stroke-width:1.4;stroke-linecap:round;stroke-dasharray:26 600;animation:oh-pulse 5.5s cubic-bezier(.45,0,.3,1) 2.6s infinite both}
.oh .lines .pulse.r{animation-delay:4.4s}
.oh .card{position:absolute;border-radius:24px;background:var(--oh-card);box-shadow:0 1px 0 rgba(255,255,255,.9) inset,0 0 0 1px rgba(0,0,0,.035),0 22px 40px -22px rgba(40,35,25,.28)}
.oh .cardL{left:110px;top:264px;width:201px;height:197px;transform:rotate(-6deg)}
.oh .cardR{left:1137px;top:366px;width:187px;height:185px;transform:rotate(8deg);border-radius:22px}
.oh .cardL .wave{position:absolute;left:30px;top:31px;width:33px;height:33px;border-radius:50%;background:#ccfbf1;display:flex;align-items:center;justify-content:center;gap:2.4px}
.oh .wave b{width:2px;border-radius:2px;background:var(--oh-teal-deep);animation:oh-eq 1.2s ease-in-out infinite}
.oh .wave b:nth-child(1){height:5px;animation-delay:-.2s}.oh .wave b:nth-child(2){height:11px;animation-delay:-.5s}.oh .wave b:nth-child(3){height:16px;animation-delay:-.1s}.oh .wave b:nth-child(4){height:11px;animation-delay:-.7s}.oh .wave b:nth-child(5){height:5px;animation-delay:-.35s}
.oh .card h4{position:absolute;font-size:17px;line-height:20px;font-weight:500;letter-spacing:-.025em;color:#151515}
.oh .card p{position:absolute;font-size:13.5px;line-height:17px;color:#8c8b88;letter-spacing:-.01em}
.oh .cardL h4{left:31px;top:83px;font-size:17.5px;line-height:20.5px}.oh .cardL p{left:31px;top:128px}
.oh .cardR h4{left:27px;top:81px;font-size:17.5px;line-height:20.5px}.oh .cardR p{left:25px;top:129px}
.oh .stack{position:absolute;left:30px;top:26px;display:flex}
.oh .stack i{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;box-shadow:0 0 0 2px var(--oh-card);margin-right:-8px;color:#0b2b28}
.oh .stack i svg{width:14px;height:14px}
.oh .badge{left:1265px;top:165px;width:90px;height:90px}
.oh .badge .orb{width:90px;height:90px;animation:oh-spin 22s linear infinite}
.oh .badge text{font-family:var(--oh-sans);font-size:8.6px;font-weight:600;letter-spacing:.2em;fill:#232323}
.oh .badge .star{position:absolute;left:30.5px;top:30.5px;width:29px;height:29px}
.oh .tl-line{left:84px;top:731px;width:29px;height:2px;background:#d9d7d2;border-radius:1px}
.oh .trusted{left:84px;top:747px;font-size:15.5px;line-height:19.5px;color:var(--oh-muted);letter-spacing:-.01em}
.oh .modchips{left:84px;top:812px;display:flex;gap:6px;flex-wrap:wrap;width:250px}
.oh .modchips span{font-size:11.5px;font-weight:500;color:var(--oh-teal-deep);background:#ccfbf1;border-radius:999px;padding:4px 10px}
.oh .br-star{left:1271px;top:771px;width:22px;height:24px}
.oh .br-line{left:1224px;top:814px;width:28px;height:2px;background:#d9d7d2;border-radius:1px}
.oh .calm{left:1270px;top:810px;font-size:16.2px;line-height:18.5px;color:var(--oh-muted);letter-spacing:-.01em}
@keyframes oh-rise{from{opacity:0;translate:0 18px;filter:blur(12px)}to{opacity:1;translate:0 0;filter:blur(0)}}
@keyframes oh-drop{from{opacity:0;transform:translateY(-12px)}to{opacity:1;transform:none}}
@keyframes oh-head{from{opacity:0;transform:translateY(70px) scale(.96);filter:blur(14px)}to{opacity:1;transform:none;filter:none}}
@keyframes oh-popL{from{opacity:0;transform:rotate(-16deg) translate(-30px,20px) scale(.86);filter:blur(8px)}to{opacity:1;transform:rotate(-6deg);filter:none}}
@keyframes oh-popR{from{opacity:0;transform:rotate(18deg) translate(30px,20px) scale(.86);filter:blur(8px)}to{opacity:1;transform:rotate(8deg);filter:none}}
@keyframes oh-floatA{0%,100%{translate:0 0;rotate:0deg}50%{translate:0 -9px;rotate:-1.2deg}}
@keyframes oh-floatB{0%,100%{translate:0 0;rotate:0deg}50%{translate:0 -8px;rotate:1.4deg}}
@keyframes oh-draw{from{stroke-dashoffset:var(--len)}to{stroke-dashoffset:0}}
@keyframes oh-pulse{0%{stroke-dashoffset:26;opacity:0}8%{opacity:1}55%{opacity:1}70%,100%{stroke-dashoffset:-330;opacity:0}}
@keyframes oh-spin{to{transform:rotate(360deg)}}
@keyframes oh-twinkle{0%,100%{transform:scale(1) rotate(0)}50%{transform:scale(.78) rotate(45deg)}}
@keyframes oh-eq{0%,100%{transform:scaleY(1)}50%{transform:scaleY(.45)}}
@keyframes oh-pop{from{opacity:0;transform:scale(.6)}to{opacity:1;transform:none}}
@keyframes oh-ringin{from{transform:translateY(60px) scale(.72)}to{transform:none}}
@keyframes oh-facein{from{opacity:0}to{opacity:1}}
.oh .in-nav{animation:oh-drop .8s cubic-bezier(.2,.8,.2,1) .1s both}
.oh .h1 .l1{animation:oh-rise 1s cubic-bezier(.2,.8,.2,1) .25s both}
.oh .h1 .l2{animation:oh-rise 1s cubic-bezier(.2,.8,.2,1) .42s both}
.oh .sub{animation:oh-rise .9s cubic-bezier(.2,.8,.2,1) .62s both}
.oh .go{animation:oh-rise .8s cubic-bezier(.2,.8,.2,1) .78s both}
.oh .watch{animation:oh-rise .8s cubic-bezier(.2,.8,.2,1) .86s both}
.oh .centre{animation:oh-head 1.5s cubic-bezier(.2,.8,.2,1) .45s both}
.oh .ringwrap{animation:oh-ringin 1.8s cubic-bezier(.2,.8,.2,1) .7s both}
.oh .st,.oh .path{animation:oh-facein 1.2s ease .9s both}
.oh .cardL{animation:oh-popL 1.1s cubic-bezier(.2,1.25,.35,1) 1.05s both}
.oh .cardR{animation:oh-popR 1.1s cubic-bezier(.2,1.25,.35,1) 1.2s both}
.oh .cardL .float{animation:oh-floatA 6s ease-in-out 2.2s infinite}
.oh .cardR .float{animation:oh-floatB 6.8s ease-in-out 2.6s infinite}
.oh .float{position:absolute;inset:0;border-radius:inherit}
.oh .lines .base{stroke-dasharray:var(--len);animation:oh-draw 1.3s cubic-bezier(.5,0,.2,1) 1.5s both}
.oh .badge{animation:oh-pop .9s cubic-bezier(.2,1.3,.4,1) 1s both}
.oh .badge .star,.oh .br-star{animation:oh-twinkle 4s ease-in-out 2s infinite}
.oh .corner{animation:oh-rise 1s cubic-bezier(.2,.8,.2,1) 1.25s both}
.oh.still *,.oh.still *::before{animation:none!important}
.oh.still .lines .pulse{display:none}
@media (prefers-reduced-motion:reduce){.oh *,.oh *::before{animation:none!important}.oh .lines .pulse{display:none}}
/* mobile variant: readable type, no scaled-down stage */
.oh-m{display:none}
@media (max-width:767px){
.oh{display:none}
.oh-m,.oh-m *{box-sizing:border-box}
.oh-m{display:block;background:#fbfaf7;color:#121212;font-family:"Orbit Inter",Inter,system-ui,sans-serif;padding:16px 20px 44px;overflow-x:clip}
.oh-m a{color:inherit;text-decoration:none}
.oh-m a:focus-visible{outline:2px solid #0f766e;outline-offset:3px;border-radius:6px}
.oh-m svg{flex:none}
.oh-m .m-nav{display:flex;align-items:center;justify-content:space-between;gap:12px}
.oh-m .m-logo{display:flex;align-items:center;gap:8px;font-size:20px;font-weight:600;letter-spacing:-.03em;min-height:44px}
.oh-m .m-logo .mark{width:30px;height:30px;border-radius:9px;background:#14b8a6;color:#04201d;display:grid;place-items:center}
.oh-m .m-logo .mark svg{width:17px;height:17px}
.oh-m .m-signin{display:inline-flex;align-items:center;min-height:44px;background:#0f172a;color:#fff;border-radius:999px;padding:10px 20px;font-size:14.5px;font-weight:500;white-space:nowrap}
.oh-m .m-h1{font-family:"Orbit Newsreader",Newsreader,Georgia,serif;text-align:center;margin-top:40px;font-weight:500}
.oh-m .m-h1 .l1{display:block;font-size:clamp(39px,12vw,47px);line-height:1.04;letter-spacing:-.05em}
.oh-m .m-h1 .l2{display:block;font-style:italic;font-weight:400;font-size:clamp(37px,11.5vw,45px);line-height:1.04;letter-spacing:-.045em}
.oh-m .m-sub{text-align:center;color:#6f6e6a;font-size:16px;line-height:23px;margin:20px auto 0;max-width:330px}
.oh-m .m-ctas{display:flex;flex-direction:column;gap:10px;margin-top:26px}
.oh-m .m-go{width:100%;background:#141414;color:#fff;border-radius:999px;min-height:52px;display:flex;align-items:center;justify-content:center;gap:8px;font-size:16px;font-weight:500;white-space:nowrap}
.oh-m .m-go svg{width:14px;height:14px}
.oh-m .m-watch{width:100%;background:#fdfcfa;box-shadow:inset 0 0 0 1px #ecebe7;border-radius:999px;min-height:52px;display:flex;align-items:center;justify-content:center;gap:10px;font-size:16px;font-weight:500;white-space:nowrap}
.oh-m .m-watch i{width:22px;height:22px;flex:none;border-radius:50%;background:#141414;display:grid;place-items:center}
.oh-m .m-watch i svg{width:8px;height:8px;margin-left:1.5px}
.oh-m .m-cap{display:flex;align-items:center;gap:8px;padding:11px 14px;color:#e2e8f0;font-size:13px;background:#0f172a}
.oh-m .m-cap .dot{width:8px;height:8px;flex:none;border-radius:50%;background:#14b8a6}
.oh-m .m-chips{display:flex;flex-wrap:wrap;gap:7px;justify-content:center;margin-top:26px}
.oh-m .m-chips span{font-size:13px;font-weight:500;color:#0f766e;background:#ccfbf1;border-radius:999px;padding:8px 13px}
.oh-m .m-corner{text-align:center;color:#6f6e6a;font-size:15px;line-height:21px;margin-top:28px}
.oh-m .m-scene{position:relative;height:336px;margin-top:30px;perspective:800px;perspective-origin:50% 50%}
.oh-m .m-world{position:absolute;inset:0;transform-style:preserve-3d}
.oh-m .m-centre{position:absolute;left:50%;top:47%;width:min(204px,56vw);transform:translate(-50%,-50%) translateZ(0)}
.oh-m .m-centre .frame{border-radius:18px;overflow:hidden;background:#0f172a;box-shadow:0 24px 44px -24px rgba(15,23,42,.45);transform:rotate(-1.2deg)}
.oh-m .m-centre img{display:block;width:100%;height:auto;aspect-ratio:720/520;object-fit:cover;object-position:top center}
.oh-m .m-ringwrap{position:absolute;left:50%;top:62%;width:0;height:0;transform-style:preserve-3d;animation:oh-ringin 1.6s cubic-bezier(.2,.8,.2,1) .5s both}
.oh-m .m-orb{position:absolute;left:0;top:0;transform-style:preserve-3d;transform:rotateX(15.7deg) rotateZ(-2.8deg)}
.oh-m .spin,.oh-m .pnl{position:absolute;left:0;top:0;transform-style:preserve-3d}
.oh-m .path{position:absolute;border-radius:50%;box-shadow:inset 0 0 0 1px rgba(30,30,30,.15);clip-path:inset(0 0 50% 0)}
.oh-m .st{position:absolute;overflow:hidden;transition:opacity .5s}
.oh-m .pn{position:absolute;left:0;top:0;border-radius:12px;overflow:hidden}
.oh-m .pn.glass{background-size:cover;background-position:center right;box-shadow:inset 0 0 0 1px #fff,inset 0 -10px 18px rgba(0,0,0,.05)}
.oh-m .pn.tile{background:#e8e6e1 center/cover no-repeat;box-shadow:inset 0 0 0 2px rgba(255,255,255,.6)}
.oh-m .pn.tile .tag{position:absolute;left:8px;bottom:7px;background:rgba(15,23,42,.88);color:#fff;font-size:11.5px;font-weight:600;letter-spacing:-.01em;padding:3px 9px;border-radius:999px;white-space:nowrap}
.oh-m .pn .ct{position:absolute;inset:0;transition:opacity .35s}
.oh-m .pnl{transition:opacity .45s ease}
.oh-m .bk{opacity:0}
.oh-m .pn i{position:absolute;left:8px;top:8px;width:21px;height:21px;border-radius:7px;display:grid;place-items:center;box-shadow:inset 0 1px 0 rgba(255,255,255,.55);color:#0b2b28}
.oh-m .pn i svg{width:13px;height:13px}
.oh-m .pn b{position:absolute;left:9px;bottom:7px;font-size:12.5px;font-weight:600;letter-spacing:-.02em;color:#191919;line-height:16px;white-space:nowrap}
.oh-m .ic-t{background:linear-gradient(150deg,#99f6e4,#14b8a6)}.oh-m .ic-n{background:linear-gradient(150deg,#b9d4ff,#2563eb);color:#fff}.oh-m .ic-s{background:linear-gradient(150deg,#bae6fd,#38bdf8)}.oh-m .ic-a{background:linear-gradient(150deg,#fde68a,#f59e0b)}.oh-m .ic-r{background:linear-gradient(150deg,#fecdd3,#f43f5e);color:#fff}.oh-m .ic-v{background:linear-gradient(150deg,#ddd6fe,#8b5cf6);color:#fff}
@media (prefers-reduced-motion:reduce){.oh-m *,.oh-m *::before{animation:none!important}}
}
`;

const svg = (paths: string) =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + paths + "</svg>";
const ICONS: Record<string, string> = {
  students: svg('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>'),
  attendance: svg('<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/><path d="m9 12 2 2 4-4"/>'),
  fees: svg('<path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/>'),
  exams: svg('<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/><path d="m9 10 2 2 4-4"/>'),
  reports: svg('<path d="M3 3v18h18"/><path d="M7 15v3M12 10v8M17 6v12"/>'),
  iemis: svg('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M9 15h6M9 11h2"/>'),
  timetable: svg('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'),
  transport: svg('<path d="M8 6v6M15 6v6M2 12h19.6"/><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/><circle cx="7" cy="18" r="2"/><path d="M9 18h6"/><circle cx="17" cy="18" r="2"/>'),
  hostel: svg('<path d="M3 21h18M5 21V7l7-4 7 4v14"/><path d="M9 21v-6h6v6"/>'),
  library: svg('<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/><path d="M9 7h6"/>'),
  communication: svg('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
  guardians: svg('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="m17 11 2 2 4-4"/>'),
  analytics: svg('<path d="M3 3v18h18"/><path d="m7 14 4-4 3 3 5-6"/>'),
  social: svg('<path d="M22 4s-.7 2.1-2 3.4c1.6 10-9.4 17.3-18 11.6 2.2.1 4.4-.6 6-2C3 15.5.5 9.6 3 5c2.2 2.6 5.6 4.1 9 4-.9-4.2 4-6.6 7-3.8 1.1 0 3-1.2 3-1.2z"/>'),
};

type Panel = [number, number, number, number, string, any?];
// [angle, arc, y, height, kind, extra] — supplied ring geometry, Academix modules.
const P: Panel[] = [[-18.1,33.5,-34.3,84.2,'card',['ic-t','students','Students','Every record, organised.']],
  [-4.9,29.2,102,74.5,'card',['ic-n','attendance','Attendance','Marked in minutes.']],
  [47.3,38.9,43.6,74.1,'card',['ic-a','fees','Fees','Invoices to receipts.']],
  [-41.5,29.6,86.4,89.7,'tile',['transport','Transport']],[44.3,29,157.6,75.6,'tile',['social','Social Media']],
  [-103.8,24,-30,92,'card',['ic-s','exams','Exams','Marks to report cards.']],[112.6,20.8,-22,90,'card',['ic-v','reports','Reports','Better decisions.']],[-105.2,21,90.9,73,'tile',['hostel','Hostel']],
  [-127.3,16,72.5,78,'card',['ic-t','iemis','IEMIS-format','Ready to submit.']],[115.5,25,120,70,'card',['ic-r','library','Library','Books, issued and returned.']],[150,22,-30,92,'card',['ic-n','communication','Communication','Notices that reach home.']],
  [178,26,70,84,'tile',['timetable','Timetable']],[-150,22,-25,100,'card',['ic-a','guardians','Guardians','Families in the loop.']],[-175,18,150,50,'card',['ic-s','analytics','Analytics','The school at a glance.']]];

function inner(k: string, x: any, W: string, H: number) {
  if (k === 'card') {
    const bg = 'background-image:linear-gradient(90deg,rgba(248,248,247,.97) 40%,rgba(248,248,247,.72) 66%,rgba(248,248,247,.18)),url(' + (IMG as any)[x[1]] + ');';
    return '<div class="pn glass" role="img" aria-label="' + x[2] + ' in Academix" style="width:' + W + 'px;height:' + H + 'px;' + bg + '"><div class="ct"><i class="' + x[0] + '">' + ICONS[x[1]] + '</i><b style="top:' + (H / 2 - 21) + 'px">' + x[2] + '</b><small style="top:' + (H / 2 + 4) + 'px">' + x[3] + '</small></div></div>'; }
  if (k === 'tile') return '<div class="pn tile" role="img" aria-label="' + x[1] + ' in Academix" style="width:' + W + 'px;height:' + H + 'px;background-image:url(' + (IMG as any)[x[0]] + ')"><span class="tag">' + x[1] + '</span></div>';
  return '<div class="pn ' + k + '" style="width:' + W + 'px;height:' + H + 'px"></div>';
}

// Mobile ring: same circling animation, 8 smaller panels 45 degrees apart
// (R=120) circling around the dashboard with clear space, back panels
// faded out instead of blank slabs, one consistent card label style.
const MP: Panel[] = [
  [-22.5,33,-6,54,'card',['ic-t','students','Students']],
  [22.5,33,4,52,'card',['ic-n','attendance','Attendance']],
  [67.5,33,-2,55,'card',['ic-a','fees','Fees']],
  [112.5,33,6,52,'card',['ic-s','exams','Exams']],
  [157.5,33,-6,54,'card',['ic-v','reports','Reports']],
  [202.5,33,3,52,'card',['ic-t','iemis','IEMIS']],
  [247.5,33,-3,55,'card',['ic-n','transport','Transport']],
  [292.5,33,5,52,'card',['ic-r','hostel','Hostel']],
];

function innerMobile(k: string, x: any, W: string, H: number) {
  if (k === 'card') {
    const bg = 'background-image:linear-gradient(90deg,rgba(248,248,247,.97) 34%,rgba(248,248,247,.68) 64%,rgba(248,248,247,.15)),url(' + (IMG as any)[x[1]] + ');';
    return '<div class="pn glass" style="width:' + W + 'px;height:' + H + 'px;' + bg + '"><div class="ct"><i class="' + x[0] + '">' + ICONS[x[1]] + '</i><b>' + x[2] + '</b></div></div>'; }
  return '<div class="pn tile" style="width:' + W + 'px;height:' + H + 'px;background-image:url(' + (IMG as any)[x[0]] + ')"><span class="tag">' + x[1] + '</span></div>';
}

// Shared ring engine: curved cylinder-strip panels on a tilted orbit,
// rAF rotation, back panels blanked. Pauses off-screen and when the tab
// is hidden; still under prefers-reduced-motion.
function buildRing(spin: HTMLDivElement, observeEl: HTMLElement, data: Panel[], R: number, ringSeconds: number, innerFn: (k: string, x: any, W: string, H: number) => string, pathY: number) {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches || navigator.webdriver || /[?&]still/.test(location.search);
  const MAXSTEP = 3.4, SPEED = 360 / ringSeconds;
  spin.innerHTML = "";
  spin.parentNode!.querySelector(".path")?.remove();
  const path = document.createElement("div"); path.className = "path";
  path.style.cssText = "width:" + 2 * (R + 3) + "px;height:" + 2 * (R + 3) + "px;left:" + -(R + 3) + "px;top:" + -(R + 3) + "px;transform:translateY(" + pathY + "px) rotateX(90deg)";
  spin.parentNode!.insertBefore(path, spin);
  const panels = data.map((p) => {
    const phi = p[0], arc = p[1], y = p[2], H = p[3], k = p[4], n = Math.ceil(arc / MAXSTEP), d = arc / n, rad = Math.PI / 180,
      W = R * arc * rad, slice = W / n, chord = 2 * R * Math.sin(d * rad / 2) + 1.2, el = document.createElement("div");
    let html = "";
    el.className = "pnl";
    for (let i = 0; i < n; i++) {
      const a = phi - arc / 2 + d * (i + .5);
      html += '<div class="st" style="width:' + chord.toFixed(2) + 'px;height:' + H + 'px;left:' + (-chord / 2).toFixed(2) + 'px;top:' + (y - H / 2) + 'px;transform:rotateY(' + a.toFixed(3) + 'deg) translateZ(' + (R * Math.cos(d * rad / 2)).toFixed(2) + 'px)"><div style="position:absolute;top:0;left:' + (-(i * slice) - (chord - slice) / 2).toFixed(2) + 'px">' + innerFn(k, p[5], W.toFixed(1), H) + '</div></div>';
    }
    el.innerHTML = html; spin.appendChild(el);
    return { el, phi, back: null as boolean | null };
  });
  const place = (a: number) => {
    spin.style.transform = "rotateY(" + a.toFixed(2) + "deg)";
    panels.forEach((p) => { const b = Math.cos((p.phi + a) * Math.PI / 180) < 0.02; if (b !== p.back) { p.back = b; p.el.classList.toggle("bk", b); } });
  };
  place(0);
  if (still) return () => path.remove();
  let raf = 0, angle = 0, last = performance.now(), visible = true;
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; last = performance.now(); }, { rootMargin: "80px" });
  io.observe(observeEl);
  const f = (now: number) => {
    const dt = Math.min(now - last, 100); last = now;
    if (visible && !document.hidden) { angle = (angle + dt / 1000 * SPEED) % 360; place(angle); }
    raf = requestAnimationFrame(f);
  };
  raf = requestAnimationFrame(f);
  return () => { cancelAnimationFrame(raf); io.disconnect(); path.remove(); };
}

const Arrow = ({ d }: { d: string }) => (
  <svg aria-hidden viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);

const MODULE_CHIPS = ["Students", "Attendance", "Fees", "Exams", "Reports", "IEMIS-format", "Timetable", "Library", "Transport", "Hostel", "Communication", "Social Media"];

export interface OrbitHeroProps {
  /** Scroll into the cinematic journey. Defaults to the #journey anchor. */
  onJourney?: () => void;
  /** Jump to the feature demos. Defaults to the #features anchor. */
  onFeatures?: () => void;
  /** Seconds for one full turn of the card ring. */
  ringSeconds?: number;
  className?: string;
}

export function OrbitHero({ onJourney, onFeatures, ringSeconds = 46, className }: OrbitHeroProps) {
  const root = useRef<HTMLElement>(null);
  const spinRef = useRef<HTMLDivElement>(null);
  const mRoot = useRef<HTMLElement>(null);
  const mSpinRef = useRef<HTMLDivElement>(null);

  // Scale the 1440px stage to the section's width.
  useLayoutEffect(() => {
    const el = root.current!;
    const ro = new ResizeObserver(([e]) => el.style.setProperty("--oh-s", String(e.contentRect.width / 1440)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A ring of curved glass panels around the dashboard (desktop stage).
  useLayoutEffect(() => {
    const rootEl = root.current!;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) rootEl.classList.add("still");
    return buildRing(spinRef.current!, rootEl, P, 339, ringSeconds, inner, -52);
  }, [ringSeconds]);

  // Same circling ring on phones: fewer, larger panels around the dashboard.
  useLayoutEffect(() => {
    return buildRing(mSpinRef.current!, mRoot.current!, MP, 120, ringSeconds, innerMobile, -20);
  }, [ringSeconds]);

  const journey = onJourney
    ? { href: "#journey", onClick: (e: React.MouseEvent) => { e.preventDefault(); onJourney(); } }
    : { href: "#journey" };
  const features = onFeatures
    ? { href: "#features", onClick: (e: React.MouseEvent) => { e.preventDefault(); onFeatures(); } }
    : { href: "#features" };

  return (
    <>
      <section ref={root} className={"oh" + (className ? " " + className : "")} aria-label="Academix introduction">
        <style>{FONTS + CSS}</style>
        <div className="oh-stage">
          <Link href="/" className="abs logo in-nav" aria-label="Academix home">
            <span className="mark"><GraduationCap aria-hidden /></span>Academix
          </Link>
          <nav className="abs menu in-nav" aria-label="Landing">
            <a {...features}>Features</a>
            <a href="#how">How it works</a>
            <a href="#modules" className="on">Modules</a>
            <Link href="/login">Sign in</Link>
          </nav>
          <Link href="/login" className="abs app in-nav">Open Academix <Arrow d="M3 9L9 3M4 3h5v5" /></Link>

          <h1 className="abs h1"><span className="l1">Your entire school,</span><span className="l2">in one calm place.</span></h1>
          <p className="abs sub">Students, attendance, fees, examinations and reports,<br />Academix keeps the whole school day together.</p>
          <Link href="/login" className="abs btn go">Sign in <Arrow d="M1.5 6h9M7 2.5L10.5 6 7 9.5" /></Link>
          <a {...journey} className="abs btn watch"><i><svg aria-hidden viewBox="0 0 8 8"><path d="M1 .6v6.8L7 4z" fill="#fff" /></svg></i>Explore modules</a>

          <svg className="abs lines" viewBox="0 0 1440 981" aria-hidden>
            <path className="base" style={{ "--len": "240" } as CSSProperties} d="M219 446C219 520 262 598 420 612" />
            <path className="base" style={{ "--len": "230" } as CSSProperties} d="M1216 548C1214 604 1176 646 1016 662" />
            <path className="pulse" d="M219 446C219 520 262 598 420 612" />
            <path className="pulse r" d="M1216 548C1214 604 1176 646 1016 662" />
          </svg>
          <div className="abs scene" aria-hidden><div className="world">
            <div className="centre">
              <div className="frame">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={IMG.centre} alt="" />
                <div className="cap"><span className="dot" /><span><b>Academix dashboard</b> · demonstration data</span></div>
              </div>
            </div>
            <div className="ringwrap"><div className="orb"><div className="spin" ref={spinRef} /></div></div>
          </div></div>

          <div className="card cardL"><div className="float" style={{ position: "absolute", inset: 0, boxShadow: "none", background: "transparent" }}>
            <span className="wave" aria-hidden><b /><b /><b /><b /><b /></span>
            <h4>Attendance,<br />simplified.</h4>
            <p>Marked period by<br />period, in minutes.</p>
          </div></div>
          <div className="card cardR"><div className="float" style={{ position: "absolute", inset: 0, boxShadow: "none", background: "transparent" }}>
            <span className="stack" aria-hidden>
              <i className="ic-t"><Users /></i>
              <i className="ic-n"><CalendarCheck /></i>
              <i className="ic-a"><Wallet /></i>
              <i className="ic-s"><FileBarChart /></i>
            </span>
            <h4>Fees to<br />report cards.</h4>
            <p>One record for<br />every student.</p>
          </div></div>

          <div className="abs badge" aria-hidden>
            <svg className="orb" viewBox="0 0 90 90"><defs><path id="oh-circ" d="M45 45m-36 0a36 36 0 1 1 72 0a36 36 0 1 1 -72 0" /></defs>
              <text><textPath href="#oh-circ" startOffset="0" textLength="222">ONE SCHOOL • ONE PLATFORM —</textPath></text></svg>
            <svg className="star" viewBox="-15 -15 30 30"><path d="M0-15C1-4 3-1.6 13 0C3 1.6 1 4 0 15C-1 4-3 1.6-13 0C-3-1.6-1-4 0-15Z" fill="#0f766e" /></svg>
          </div>

          <span className="abs tl-line corner" aria-hidden />
          <p className="abs trusted corner">Built for Nepali schools.<br />IEMIS-format reports, BS dates.</p>
          <div className="abs modchips corner" aria-hidden>
            <span>Library</span><span>Communication</span><span>Guardians</span>
          </div>

          <svg className="abs br-star" viewBox="-11 -12 22 24" aria-hidden><path d="M0-12C.8-3.2 2.4-1.2 10 0C2.4 1.2.8 3.2 0 12C-.8 3.2-2.4 1.2-10 0C-2.4-1.2-.8-3.2 0-12Z" fill="#141414" /></svg>
          <span className="abs br-line corner" aria-hidden />
          <p className="abs calm corner">Less paperwork.<br />More teaching.</p>
        </div>
      </section>

      {/* Phone variant: same story, readable type, no shrunken stage. */}
      <section ref={mRoot} className="oh-m" aria-label="Academix introduction">
        <div className="m-nav">
          <Link href="/" className="m-logo" aria-label="Academix home">
            <span className="mark"><GraduationCap aria-hidden /></span>Academix
          </Link>
          <Link href="/login" className="m-signin">Sign in</Link>
        </div>
        <p className="m-h1" aria-hidden="true"><span className="l1">Your entire school,</span><span className="l2">in one calm place.</span></p>
        <p className="m-sub">Students, attendance, fees, examinations and reports. Academix keeps the whole school day together.</p>
        <div className="m-ctas">
          <Link href="/login" className="m-go">Sign in <Arrow d="M1.5 6h9M7 2.5L10.5 6 7 9.5" /></Link>
          <a {...journey} className="m-watch"><i><svg aria-hidden viewBox="0 0 8 8"><path d="M1 .6v6.8L7 4z" fill="#fff" /></svg></i>Explore modules</a>
        </div>
        <div className="m-scene" aria-hidden>
          <div className="m-world">
          <div className="m-centre">
            <div className="frame">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={IMG.centreMobile} alt="" width={720} height={520} />
              <div className="m-cap"><span className="dot" /><span><b>Academix dashboard</b> · demonstration data</span></div>
            </div>
          </div>
          <div className="m-ringwrap"><div className="m-orb"><div className="spin" ref={mSpinRef} /></div></div>
          </div>
        </div>
        <div className="m-chips" aria-label="Modules">
          {MODULE_CHIPS.map((m) => <span key={m}>{m}</span>)}
        </div>
        <p className="m-corner">Built for Nepali schools, with IEMIS-format reports and BS dates.<br />Less paperwork. More teaching.</p>
      </section>
    </>
  );
}

export default OrbitHero;

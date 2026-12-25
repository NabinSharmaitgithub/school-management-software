"use client";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0, padding: 24 }}>
        <main>
          <h1>Something went wrong</h1>
          <p>The portal hit an unexpected error{error.digest ? ` (reference ${error.digest})` : ""}.</p>
          <button type="button" onClick={reset} style={{ minHeight: 44, padding: "10px 20px" }}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}

import { Link } from "react-router";

export default function NotFound({ what = "page" }: { what?: string }) {
  return (
    <>
      <Link to="/">← Back to dashboard</Link>
      <h1>Not found</h1>
      <p className="muted">That {what} doesn't exist. It may have been deleted.</p>
    </>
  );
}

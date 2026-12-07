/** The "Receipt / TRACKER" wordmark's two lines. Wrap it in an element with the `wordmark` class. */
export function WordmarkText() {
  return (
    <>
      <span className="wordmark-main">Receipt</span>
      <span className="wordmark-sub"><span className="wordmark-perf" aria-hidden="true" />Tracker</span>
    </>
  );
}

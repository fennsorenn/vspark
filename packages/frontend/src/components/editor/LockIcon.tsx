/** The lock of a tree row's lock button (compose layers, stage nodes): a
 *  monochrome SVG (stroke = currentColor), so the button's `color` applies. */
export function LockIcon({
  locked,
  size = 12,
}: {
  locked: boolean;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect x="4" y="11" width="16" height="10" rx="2" />
      {locked ? (
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      ) : (
        <path d="M8 11V7a4 4 0 0 1 7.8-1.3" />
      )}
    </svg>
  );
}

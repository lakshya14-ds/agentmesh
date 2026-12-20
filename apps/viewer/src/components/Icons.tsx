import type { ClaimStatus } from "@agentmesh/contracts";

interface IconProps {
  className?: string;
}

export function UploadIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M10 13V4" />
      <path d="M6.5 7.5 10 4l3.5 3.5" />
      <path d="M4 13.5v1.5A1.5 1.5 0 0 0 5.5 16.5h9A1.5 1.5 0 0 0 16 15v-1.5" />
    </svg>
  );
}

export function SampleIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M5 3.5h6.5L15 7v9.5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1Z" />
      <path d="M11 3.5V7.5h4" />
      <path d="M7 11h5.5" />
      <path d="M7 14h3.5" />
    </svg>
  );
}

export function AlertIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M10 3.2 2.8 16h14.4L10 3.2Z" />
      <path d="M10 8v3.7" />
      <circle cx="10" cy="14" r="0.6" fill="currentColor" />
    </svg>
  );
}

export function ArrowLeftIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M15.5 10H4.5" />
      <path d="m9 5.5-4.5 4.5L9 14.5" />
    </svg>
  );
}

export function StatusIcon({ status, className = "h-3.5 w-3.5" }: { status: ClaimStatus; className?: string }) {
  switch (status) {
    case "applicable":
      return (
        <svg
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <circle cx="8" cy="8" r="6.25" />
          <path d="m5.4 8.2 1.7 1.7 3.5-3.7" />
        </svg>
      );
    case "needs-fresh-check":
      return (
        <svg
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <path d="M13.2 7.5A5.3 5.3 0 1 1 11.7 4" />
          <path d="M11.8 1.8v2.6H9.2" />
        </svg>
      );
    case "historical-pending":
      return (
        <svg
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <circle cx="8" cy="8" r="6.25" />
          <path d="M8 4.8v3.5l2.3 1.3" />
        </svg>
      );
    case "unverified":
      return (
        <svg
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <circle cx="8" cy="8" r="6.25" />
          <path d="M6.4 6.2a1.7 1.7 0 0 1 3.3.6c0 1.2-1.7 1.3-1.7 2.6" />
          <circle cx="8" cy="11.6" r="0.55" fill="currentColor" />
        </svg>
      );
  }
}

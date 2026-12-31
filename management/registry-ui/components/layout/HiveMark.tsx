import React from 'react';

/**
 * Hive brand mark: a honeycomb hexagon ring with a solid center node.
 * Uses currentColor so it adapts to any tile / theme; sized by className.
 */
export function HiveMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 1.5 21.093 6.75v10.5L12 22.5 2.907 17.25V6.75L12 1.5Zm0 3.5L5.938 8.5v7L12 19l6.062-3.5v-7L12 5Z"
      />
      <path d="M12 9 14.598 10.5v3L12 15l-2.598-1.5v-3L12 9Z" />
    </svg>
  );
}

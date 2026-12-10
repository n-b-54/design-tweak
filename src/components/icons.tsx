/** Small outline device icon: 0 = this window (monitor), else picked by preview width. */
export function DeviceIcon({w}: {w: number}) {
  const p = {fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const}
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" {...p}>
      {w === 0 ? (
        <>
          <rect x="2" y="3" width="20" height="14" rx="2" />
          <path d="M8 21h8M12 17v4" />
        </>
      ) : w < 600 ? (
        <>
          <rect x="6" y="2" width="12" height="20" rx="2" />
          <path d="M12 18h.01" />
        </>
      ) : w < 1100 ? (
        <>
          <rect x="4" y="2" width="16" height="20" rx="2" />
          <path d="M12 18h.01" />
        </>
      ) : (
        <>
          <rect x="3" y="4" width="18" height="12" rx="2" />
          <path d="M2 20h20" />
        </>
      )}
    </svg>
  )
}

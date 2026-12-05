export function SidebarBrand() {
  return (
    <div className="brand" aria-label="M2U & Top-Up, Afghan Power" lang="en">
      <span className="brand-icon" aria-hidden="true">
        <svg width="30" height="30" viewBox="0 0 112 112">
          <path d="M26 92 A47 47 0 0 1 73 12 M83 18 A47 47 0 0 1 39 100" fill="none" stroke="currentColor" strokeWidth="8" opacity=".6" />
          <path d="M83 5 34 57H57L29 107 83 49H60Z" fill="currentColor" stroke="none" />
        </svg>
      </span>
      <div dir="ltr">
        M2U &amp; Top-Up
        <small>Afghan Power</small>
      </div>
    </div>
  );
}

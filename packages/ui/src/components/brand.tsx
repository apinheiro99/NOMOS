/** Two dotted waves in the logo gradient, at the bottom of the screen. */
export const Backdrop = () => (
  <svg className="backdrop" viewBox="0 0 1440 420" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="wave"><stop offset="0" /><stop offset="1" /></linearGradient></defs>
    <path d="M0 260C240 120 480 120 720 250S1200 390 1440 220" />
    <path d="M0 320C260 400 460 380 720 290S1180 180 1440 320" />
  </svg>
);

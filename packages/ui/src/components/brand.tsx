/** Dotted waves in the logo gradient, drifting behind the whole screen. */
export const Backdrop = () => (
  <svg className="backdrop" viewBox="0 0 1440 900" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="wave" gradientUnits="userSpaceOnUse" x1="0" x2="1440"><stop offset="0" /><stop offset="1" /></linearGradient></defs>
    <path d="M0 130C240 20 480 40 720 140S1200 260 1440 90" />
    <path d="M0 250C300 380 520 150 760 220S1200 420 1440 300" />
    <path d="M0 430C220 300 520 320 720 450S1180 560 1440 390" />
    <path d="M0 560C260 680 460 620 720 540S1200 430 1440 610" />
    <path d="M0 710C240 590 480 590 720 700S1200 820 1440 670" />
    <path d="M0 820C260 890 460 870 720 780S1180 690 1440 830" />
  </svg>
);

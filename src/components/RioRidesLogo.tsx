import React from 'react';

export const RioRidesLogo: React.FC<{className?: string}> = ({className = 'w-9 h-9'}) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <rect width="64" height="64" rx="14" fill="#0D7377" />
    {/* Bus body */}
    <rect x="14" y="13" width="36" height="33" rx="6" fill="#FAF9F6" />
    {/* Route destination sign */}
    <rect x="20" y="16" width="24" height="4" rx="2" fill="#18181B" />
    <rect x="25" y="17.2" width="14" height="1.6" rx="0.8" fill="#C25E28" />
    {/* Panoramic bus windshield */}
    <rect x="17" y="22" width="30" height="12" rx="3" fill="#18181B" />
    <path d="M20 24.5H25L22 31.5H18.5L20 24.5Z" fill="#FAF9F6" fillOpacity="0.16" />
    {/* Side mirrors */}
    <rect x="10.5" y="23" width="2.5" height="6" rx="1.25" fill="#FAF9F6" />
    <rect x="51" y="23" width="2.5" height="6" rx="1.25" fill="#FAF9F6" />
    {/* Headlights & grille */}
    <rect x="17.5" y="37" width="6" height="3.5" rx="1.75" fill="#C25E28" />
    <rect x="40.5" y="37" width="6" height="3.5" rx="1.75" fill="#C25E28" />
    <rect x="26.5" y="37.8" width="11" height="2" rx="1" fill="#18181B" fillOpacity="0.22" />
    {/* Bumper */}
    <rect x="16" y="42.5" width="32" height="2" rx="1" fill="#E5E0D8" />
    {/* Tires */}
    <rect x="17.5" y="46" width="6" height="5" rx="2" fill="#18181B" />
    <rect x="40.5" y="46" width="6" height="5" rx="2" fill="#18181B" />
  </svg>
);

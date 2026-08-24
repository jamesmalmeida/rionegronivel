'use client';

import React from 'react';

export default function AnimatedLogo({ 
  className = "", 
  isAnimating = false 
}: { 
  className?: string;
  isAnimating?: boolean;
}) {
  return (
    <div className={`relative overflow-hidden rounded-xl bg-white ${className}`}>
      <img
        src="/logo.png"
        alt="RioMafra Alerta Logo"
        className="w-full h-full object-cover"
      />
    </div>
  );
}

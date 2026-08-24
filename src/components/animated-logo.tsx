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
    <div className={`relative overflow-hidden rounded-xl bg-slate-50 ${className}`}>
      <svg 
        className="w-full h-full" 
        viewBox="0 0 512 512" 
        fill="none" 
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="riverGradComp" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#C59B6D" />
            <stop offset="50%" stopColor="#B08453" />
            <stop offset="100%" stopColor="#8F6236" />
          </linearGradient>
          <linearGradient id="riverBackGradComp" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#D8B185" />
            <stop offset="100%" stopColor="#BF9364" />
          </linearGradient>
        </defs>

        {/* Fundo suave */}
        <rect width="512" height="512" fill="#F8FAFC" />

        {/* ================= RIO EM MARROM CLARO ================= */}
        <path 
          d="M 0 310 Q 130 285 260 315 T 512 300 L 512 512 L 0 512 Z" 
          fill="url(#riverBackGradComp)" 
        />
        <path 
          d="M 0 345 Q 140 325 280 355 T 512 335 L 512 512 L 0 512 Z" 
          fill="url(#riverGradComp)" 
        />
        
        {/* Linhas de água sutis */}
        <path 
          d="M 60 385 Q 160 375 250 390 Q 350 405 450 380" 
          stroke="#E2C7A7" 
          strokeWidth="6" 
          strokeLinecap="round" 
          opacity="0.6" 
        />
        <path 
          d="M 120 430 Q 230 420 330 435 Q 390 445 440 430" 
          stroke="#E2C7A7" 
          strokeWidth="5" 
          strokeLinecap="round" 
          opacity="0.45" 
        />

        {/* ================= PONTE METÁLICA SIMPLISTA ================= */}
        {/* Pilares */}
        <rect x="76" y="270" width="28" height="90" rx="5" fill="#334155" />
        <rect x="408" y="270" width="28" height="90" rx="5" fill="#334155" />
        <rect x="70" y="262" width="40" height="12" rx="3" fill="#1E293B" />
        <rect x="402" y="262" width="40" height="12" rx="3" fill="#1E293B" />

        {/* Deck da Ponte */}
        <rect x="36" y="258" width="440" height="14" rx="4" fill="#0F172A" />

        {/* Treliça Superior */}
        <path 
          d="M 88 260 L 160 148 L 352 148 L 424 260" 
          stroke="#1E293B" 
          strokeWidth="13" 
          strokeLinecap="round" 
          strokeLinejoin="round" 
        />
        <line x1="156" y1="148" x2="356" y2="148" stroke="#0F172A" strokeWidth="14" strokeLinecap="round" />

        {/* Montantes Verticais */}
        <line x1="160" y1="148" x2="160" y2="260" stroke="#1E293B" strokeWidth="11" strokeLinecap="round" />
        <line x1="224" y1="148" x2="224" y2="260" stroke="#1E293B" strokeWidth="11" strokeLinecap="round" />
        <line x1="288" y1="148" x2="288" y2="260" stroke="#1E293B" strokeWidth="11" strokeLinecap="round" />
        <line x1="352" y1="148" x2="352" y2="260" stroke="#1E293B" strokeWidth="11" strokeLinecap="round" />

        {/* Diagonais da Treliça */}
        <line x1="88" y1="260" x2="160" y2="148" stroke="#334155" strokeWidth="10" strokeLinecap="round" />
        <line x1="160" y1="260" x2="224" y2="148" stroke="#334155" strokeWidth="9" strokeLinecap="round" />
        <line x1="224" y1="148" x2="288" y2="260" stroke="#334155" strokeWidth="9" strokeLinecap="round" />
        <line x1="288" y1="260" x2="352" y2="148" stroke="#334155" strokeWidth="9" strokeLinecap="round" />
        <line x1="352" y1="148" x2="424" y2="260" stroke="#334155" strokeWidth="10" strokeLinecap="round" />
      </svg>
    </div>
  );
}

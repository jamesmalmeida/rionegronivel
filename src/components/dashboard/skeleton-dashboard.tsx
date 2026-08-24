'use client';

import AnimatedLogo from '@/components/animated-logo';

export default function SkeletonDashboard() {
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-50">
      <div className="w-24 h-24 mb-4 shadow-md rounded-2xl overflow-hidden border border-slate-200 bg-white">
        <AnimatedLogo className="w-full h-full" isAnimating={false} />
      </div>
      <h2 className="text-lg font-bold text-slate-900 tracking-tight">
        RioMafra Alerta
      </h2>
      <p className="text-xs text-slate-500 font-medium mt-1">
        Carregando informações...
      </p>
    </div>
  );
}

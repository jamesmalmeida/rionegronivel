'use client';

import AnimatedLogo from '@/components/animated-logo';

export default function SkeletonDashboard() {
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-50">
      <div className="w-32 h-32 mb-6 shadow-2xl rounded-3xl overflow-hidden border-4 border-white">
        <AnimatedLogo className="w-full h-full" isAnimating={true} />
      </div>
      <h2 className="text-xl font-black text-slate-900 tracking-tight animate-pulse">
        RioMafra Alerta
      </h2>
      <p className="text-sm text-slate-500 font-medium mt-2">
        Avaliando nível do rio...
      </p>
    </div>
  );
}

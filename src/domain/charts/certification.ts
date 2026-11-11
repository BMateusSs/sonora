export type CertificationTier = "gold" | "platinum" | "diamond";

export interface CertificationLevel {
  tier: CertificationTier;
  label: string;
  threshold: number;
}

export interface CertificationProgress {
  current: CertificationLevel | null;
  next: CertificationLevel;
  remaining: number;
  progress: number;
}

export function certificationForSales(sales: number): CertificationLevel | null {
  if (sales >= 10_000_000) {
    const multiplier = Math.floor(sales / 10_000_000);
    return { tier: "diamond", label: multiplier > 1 ? `${multiplier}x Diamante` : "Diamante", threshold: multiplier * 10_000_000 };
  }
  if (sales >= 1_000_000) {
    const multiplier = Math.floor(sales / 1_000_000);
    return { tier: "platinum", label: multiplier > 1 ? `${multiplier}x Platina` : "Platina", threshold: multiplier * 1_000_000 };
  }
  if (sales >= 500_000) return { tier: "gold", label: "Ouro", threshold: 500_000 };
  return null;
}

export function certificationProgress(sales: number): CertificationProgress {
  const current = certificationForSales(sales);
  let next: CertificationLevel;
  let lowerThreshold: number;

  if (sales < 500_000) {
    next = { tier: "gold", label: "Ouro", threshold: 500_000 };
    lowerThreshold = 0;
  } else if (sales < 1_000_000) {
    next = { tier: "platinum", label: "Platina", threshold: 1_000_000 };
    lowerThreshold = 500_000;
  } else if (sales < 10_000_000) {
    const multiplier = Math.floor(sales / 1_000_000) + 1;
    next = multiplier === 10
      ? { tier: "diamond", label: "Diamante", threshold: 10_000_000 }
      : { tier: "platinum", label: `${multiplier}x Platina`, threshold: multiplier * 1_000_000 };
    lowerThreshold = multiplier === 10 ? 9_000_000 : (multiplier - 1) * 1_000_000;
  } else {
    const multiplier = Math.floor(sales / 10_000_000) + 1;
    next = { tier: "diamond", label: `${multiplier}x Diamante`, threshold: multiplier * 10_000_000 };
    lowerThreshold = (multiplier - 1) * 10_000_000;
  }

  return {
    current,
    next,
    remaining: Math.max(0, next.threshold - sales),
    progress: Math.min(100, Math.max(0, ((sales - lowerThreshold) / (next.threshold - lowerThreshold)) * 100)),
  };
}

import { DEFAULT_CHART_RULES, type CertificationThresholds } from "./settings";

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

export function certificationForSales(
  sales: number,
  thresholds: CertificationThresholds = DEFAULT_CHART_RULES.certificationThresholds.album,
): CertificationLevel | null {
  if (sales >= thresholds.diamond) {
    const multiplier = Math.floor(sales / thresholds.diamond);
    return { tier: "diamond", label: multiplier > 1 ? `${multiplier}x Diamante` : "Diamante", threshold: multiplier * thresholds.diamond };
  }
  if (sales >= thresholds.platinum) {
    const multiplier = Math.floor(sales / thresholds.platinum);
    return { tier: "platinum", label: multiplier > 1 ? `${multiplier}x Platina` : "Platina", threshold: multiplier * thresholds.platinum };
  }
  if (sales >= thresholds.gold) return { tier: "gold", label: "Ouro", threshold: thresholds.gold };
  return null;
}

export function certificationProgress(
  sales: number,
  thresholds: CertificationThresholds = DEFAULT_CHART_RULES.certificationThresholds.album,
): CertificationProgress {
  const current = certificationForSales(sales, thresholds);
  let next: CertificationLevel;
  let lowerThreshold: number;

  if (sales < thresholds.gold) {
    next = { tier: "gold", label: "Ouro", threshold: thresholds.gold };
    lowerThreshold = 0;
  } else if (sales < thresholds.platinum) {
    next = { tier: "platinum", label: "Platina", threshold: thresholds.platinum };
    lowerThreshold = thresholds.gold;
  } else if (sales < thresholds.diamond) {
    const platinumMultiplier = Math.floor(sales / thresholds.platinum) + 1;
    const nextPlatinumThreshold = platinumMultiplier * thresholds.platinum;
    const nextThreshold = Math.min(nextPlatinumThreshold, thresholds.diamond);
    next = nextThreshold === thresholds.diamond
      ? { tier: "diamond", label: "Diamante", threshold: thresholds.diamond }
      : { tier: "platinum", label: `${platinumMultiplier}x Platina`, threshold: nextThreshold };
    lowerThreshold = Math.max(thresholds.platinum, nextThreshold - thresholds.platinum);
  } else {
    const multiplier = Math.floor(sales / thresholds.diamond) + 1;
    next = { tier: "diamond", label: `${multiplier}x Diamante`, threshold: multiplier * thresholds.diamond };
    lowerThreshold = (multiplier - 1) * thresholds.diamond;
  }

  return {
    current,
    next,
    remaining: Math.max(0, next.threshold - sales),
    progress: Math.min(100, Math.max(0, ((sales - lowerThreshold) / (next.threshold - lowerThreshold)) * 100)),
  };
}

"use client";

import type { CatalogSort } from "@/domain/charts/types";

const sortOptions: Array<{ value: CatalogSort; label: string }> = [
  { value: "points", label: "Pontos" },
  { value: "weeks", label: "Semanas" },
  { value: "peak", label: "Pico" },
  { value: "plays", label: "Plays" },
  { value: "sales", label: "Vendas" },
];

export default function CatalogSortControl({
  value,
  onChange,
  className = "",
}: {
  value: CatalogSort;
  onChange: (value: CatalogSort) => void;
  className?: string;
}) {
  return (
    <div className={`catalog-sort-control ${className}`}>
      <span className="catalog-sort-label">Ordenar por</span>
      <div className="catalog-sort-options" role="group" aria-label="Ordenar itens por">
        {sortOptions.map((option) => (
          <button
            type="button"
            className={value === option.value ? "selected" : ""}
            aria-pressed={value === option.value}
            key={option.value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

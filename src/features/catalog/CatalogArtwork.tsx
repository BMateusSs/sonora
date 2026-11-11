"use client";

import { useState } from "react";
import type { CatalogItemView } from "./types";

export default function CatalogArtwork({ item, large = false }: { item: CatalogItemView; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  const imageUrl = item.thumbnailUrl ?? item.imageUrl;
  const image = imageUrl && !failed
    ? <img src={imageUrl} alt={`Capa de ${item.name}`} loading="lazy" onError={() => setFailed(true)} />
    : <span aria-label="Capa não disponível">♫</span>;

  return (
    <div className={`artwork ${large ? "artwork-large" : ""} ${!imageUrl || failed ? "artwork-placeholder" : ""}`}>
      {item.imageHref && imageUrl && !failed
        ? <a className="artwork-image-link" href={item.imageHref} target="_blank" rel="noreferrer" aria-label={`Abrir ${item.name} no serviço de origem`}>{image}</a>
        : image}
    </div>
  );
}

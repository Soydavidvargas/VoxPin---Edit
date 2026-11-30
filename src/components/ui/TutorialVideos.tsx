import { useState } from 'react';
import { ExternalLink, PlayCircle } from 'lucide-react';

const videos = [
  { id: 'VkcQuTKK9qc', title: '¿Qué es Votality?' },
  { id: 'SZncDiN6dfQ', title: 'Cómo registrar una encuesta' },
  { id: 'w1UpqiNhZDY', title: 'Cómo preparar las preguntas' },
];

export function TutorialVideos() {
  const [selected, setSelected] = useState(videos[0]);

  return (
    <div className="grid min-w-0 gap-4">
      <iframe
        key={selected.id}
        src={`https://www.youtube.com/embed/${selected.id}?rel=0&playsinline=1`}
        referrerPolicy="strict-origin-when-cross-origin"
        title={selected.title}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        allowFullScreen
        className="aspect-video min-h-[200px] w-full rounded-md border-0 bg-black"
      />

      <div role="group" aria-label="Elegir un video" className="grid gap-2 sm:grid-cols-3">
        {videos.map((video) => (
          <button
            key={video.id}
            type="button"
            aria-pressed={selected.id === video.id}
            onClick={() => setSelected(video)}
            className={`flex min-h-11 items-center gap-2 rounded-md border px-3 py-2 text-left text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 ${
              selected.id === video.id
                ? 'border-emerald-400 bg-emerald-950 text-white'
                : 'border-neutral-700 bg-neutral-900 text-neutral-200 hover:border-neutral-400'
            }`}
          >
            <PlayCircle aria-hidden="true" className="size-4 shrink-0" />
            {video.title}
          </button>
        ))}
      </div>

      <a
        href={`https://www.youtube.com/watch?v=${selected.id}`}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-11 w-fit items-center gap-2 rounded-md px-2 text-sm font-medium text-neutral-200 underline decoration-neutral-500 underline-offset-4 hover:text-white focus-visible:outline-2 focus-visible:outline-emerald-400"
      >
        Abrir en YouTube
        <ExternalLink aria-hidden="true" className="size-4" />
        <span className="sr-only"> (nueva pestaña)</span>
      </a>
    </div>
  );
}

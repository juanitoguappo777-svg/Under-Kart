import * as THREE from 'three';

export function createRng(initialSeed = 11): () => number {
  let seed = initialSeed;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

export interface ProceduralTextures {
  asphalt: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  kerb: THREE.CanvasTexture;
  sand: THREE.CanvasTexture;
  wall: THREE.CanvasTexture;
  crowd: THREE.CanvasTexture;
  build: THREE.CanvasTexture;
  teal: THREE.CanvasTexture;
  checker: THREE.CanvasTexture;
  flag: THREE.CanvasTexture;
  frond: THREE.CanvasTexture;
  signStart: THREE.CanvasTexture;
  signFinish: THREE.CanvasTexture;
  question: THREE.CanvasTexture;
  glow: THREE.CanvasTexture;
  leo: THREE.CanvasTexture;
  hoodieGrey: THREE.CanvasTexture;
  flameTee: THREE.CanvasTexture;
  sealFur: THREE.CanvasTexture;
  boarFur: THREE.CanvasTexture;
  mooseFur: THREE.CanvasTexture;
  stripe: THREE.CanvasTexture;
  groveTee: THREE.CanvasTexture;
  chevron: THREE.CanvasTexture;
  pedestal: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number, rng: () => number): ProceduralTextures {
  const created: THREE.CanvasTexture[] = [];
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));

  function makeTex(
    w: number,
    h: number,
    draw: (g: CanvasRenderingContext2D, w: number, h: number) => void,
    rx?: number,
    ry?: number,
    smooth = false,
  ): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (ctx) {
      draw(ctx, w, h);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    if (rx) t.repeat.set(rx, ry ?? rx);
    t.anisotropy = aniso;
    t.magFilter = smooth ? THREE.LinearFilter : THREE.LinearFilter;
    created.push(t);
    return t;
  }

  function speckle(
    g: CanvasRenderingContext2D,
    w: number,
    h: number,
    n: number,
    cols: string[],
    s: number,
  ) {
    for (let i = 0; i < n; i++) {
      g.fillStyle = cols[(rng() * cols.length) | 0];
      g.fillRect(rng() * w, rng() * h, s, s);
    }
  }

  // 512x512 weathered race tarmac matching dusk circuit look
  const asphalt = makeTex(512, 512, (g, w, h) => {
    g.fillStyle = '#403a3c';
    g.fillRect(0, 0, w, h);

    const edgeGrad = g.createLinearGradient(0, 0, w, 0);
    edgeGrad.addColorStop(0, 'rgba(175,134,92,0.28)');
    edgeGrad.addColorStop(0.08, 'rgba(175,134,92,0)');
    edgeGrad.addColorStop(0.92, 'rgba(175,134,92,0)');
    edgeGrad.addColorStop(1, 'rgba(175,134,92,0.28)');
    g.fillStyle = edgeGrad;
    g.fillRect(0, 0, w, h);

    speckle(
      g,
      w,
      h,
      16000,
      ['rgba(18,14,16,0.38)', 'rgba(128,116,108,0.22)', 'rgba(72,64,62,0.34)', 'rgba(195,165,135,0.10)'],
      2,
    );

    // Polished rubber racing tracks
    for (const cx of [0.24, 0.36, 0.64, 0.76]) {
      const gr = g.createLinearGradient(w * (cx - 0.06), 0, w * (cx + 0.06), 0);
      gr.addColorStop(0, 'rgba(12,10,12,0)');
      gr.addColorStop(0.5, 'rgba(12,10,12,0.34)');
      gr.addColorStop(1, 'rgba(12,10,12,0)');
      g.fillStyle = gr;
      g.fillRect(w * (cx - 0.06), 0, w * 0.12, h);
    }

    // Fine asphalt tar seams
    g.strokeStyle = 'rgba(14,10,10,0.42)';
    g.lineWidth = 2;
    for (let k = 0; k < 7; k++) {
      let sx = rng() * w;
      let sy = rng() * h;
      g.beginPath();
      g.moveTo(sx, sy);
      for (let s = 0; s < 5; s++) {
        sx += (rng() - 0.5) * 44;
        sy += 16 + rng() * 24;
        g.lineTo(sx, sy);
      }
      g.stroke();
    }

    // Crisp white edge lines & warm dashed center lines
    g.fillStyle = '#ebe3d5';
    g.fillRect(w * 0.025, 0, w * 0.02, h);
    g.fillRect(w * 0.955, 0, w * 0.02, h);

    g.fillStyle = 'rgba(242, 226, 194, 0.78)';
    g.fillRect(w * 0.492, h * 0.06, w * 0.016, h * 0.34);
    g.fillRect(w * 0.492, h * 0.56, w * 0.016, h * 0.34);
  });

  // Linear grayscale roughness map for sunset specular reflection along tire lanes
  const asphaltRoughness = makeTex(256, 256, (g, w, h) => {
    g.fillStyle = '#c8c8c8';
    g.fillRect(0, 0, w, h);
    for (const cx of [0.24, 0.36, 0.64, 0.76]) {
      const gr = g.createLinearGradient(w * (cx - 0.08), 0, w * (cx + 0.08), 0);
      gr.addColorStop(0, 'rgba(110,110,110,0)');
      gr.addColorStop(0.5, 'rgba(95,95,95,0.85)');
      gr.addColorStop(1, 'rgba(110,110,110,0)');
      g.fillStyle = gr;
      g.fillRect(w * (cx - 0.08), 0, w * 0.16, h);
    }
    speckle(g, w, h, 3500, ['rgba(255,255,255,0.16)', 'rgba(45,45,45,0.18)'], 2);
  });
  asphaltRoughness.colorSpace = THREE.NoColorSpace;

  // 64x128 beveled red/cream racing kerbs with tire scuffs
  const kerb = makeTex(64, 128, (g, w, h) => {
    g.fillStyle = '#d8382c';
    g.fillRect(0, 0, w, h / 2);
    g.fillStyle = '#efe8da';
    g.fillRect(0, h / 2, w, h / 2);

    // Beveled concrete lip shadows
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.fillRect(0, 0, 5, h);
    g.fillRect(w - 5, 0, 5, h);
    g.fillStyle = 'rgba(255,255,255,0.16)';
    g.fillRect(5, 0, 4, h);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.fillRect(0, h / 2 - 2, w, 4);
    speckle(g, w, h, 260, ['rgba(20,14,12,0.24)'], 2);
  });

  // 512x512 wind-swept sunset desert sand with dune ripples and pebbles
  const sand = makeTex(
    512,
    512,
    (g, w, h) => {
      g.fillStyle = '#b98d5c';
      g.fillRect(0, 0, w, h);

      // Soft wind ripples
      for (let y = 0; y < h; y += 16) {
        const wave = Math.sin((y / h) * Math.PI * 6) * 0.5 + 0.5;
        g.fillStyle = `rgba(225, 182, 124, ${(0.08 + wave * 0.1).toFixed(3)})`;
        g.fillRect(0, y, w, 7);
        g.fillStyle = `rgba(110, 74, 42, ${(0.06 + (1 - wave) * 0.08).toFixed(3)})`;
        g.fillRect(0, y + 8, w, 5);
      }

      speckle(
        g,
        w,
        h,
        16000,
        ['rgba(118,84,48,0.34)', 'rgba(220,185,134,0.32)', 'rgba(85,58,34,0.28)', 'rgba(170,115,72,0.22)'],
        2,
      );

      // Scattered desert pebbles & dry tufts
      for (let i = 0; i < 65; i++) {
        g.fillStyle = rng() < 0.5 ? '#6f5136' : '#8d6f49';
        g.fillRect(rng() * w, rng() * h, 4 + rng() * 4, 3 + rng() * 3);
      }
    },
    240,
    240,
  );

  // 512x128 detailed sponsor & safety track barriers with panel rivets
  const wall = makeTex(512, 128, (g, w, h) => {
    g.fillStyle = '#dbd1c2';
    g.fillRect(0, 0, w, h);

    // Top & bottom hazard rail stripes
    g.fillStyle = '#cf372b';
    g.fillRect(0, 0, w, 18);
    g.fillRect(0, h - 18, w, 18);
    g.fillStyle = '#fff5e4';
    g.fillRect(0, 18, w, 6);
    g.fillRect(0, h - 24, w, 6);

    // Panel divider seams
    g.fillStyle = 'rgba(20,15,12,0.25)';
    g.fillRect(0, 24, 4, h - 48);
    g.fillRect(w / 2 - 2, 24, 4, h - 48);

    // Left sponsor: OASIS COLA
    g.fillStyle = '#1b2b4e';
    g.fillRect(14, 34, 226, 60);
    g.strokeStyle = '#ffd27a';
    g.lineWidth = 3;
    g.strokeRect(14, 34, 226, 60);
    g.fillStyle = '#ffd27a';
    g.font = 'bold 34px Arial Black,Impact,sans-serif';
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    g.fillText('OASIS COLA', 127, 65);

    // Right sponsor: TURBO-GAS
    g.fillStyle = '#245e38';
    g.fillRect(272, 34, 226, 60);
    g.strokeStyle = '#fff3dc';
    g.strokeRect(272, 34, 226, 60);
    g.fillStyle = '#fff';
    g.fillText('TURBO-GAS', 385, 65);

    // Rivets & grime
    g.fillStyle = 'rgba(40,32,28,0.45)';
    for (let x = 24; x < w; x += 64) {
      g.fillRect(x, 26, 4, 4);
      g.fillRect(x, h - 30, 4, 4);
    }
    speckle(g, w, h, 900, ['rgba(0,0,0,0.14)', 'rgba(255,220,180,0.08)'], 2);
  });

  // 512x256 animated-feel PS2 grandstand crowd with concrete risers & flags
  const crowd = makeTex(
    512,
    256,
    (g, w, h) => {
      g.fillStyle = '#2d2328';
      g.fillRect(0, 0, w, h);
      const cols = ['#e05c3c', '#f0ca5d', '#4f82d0', '#f0e7d6', '#8446aa', '#3fa892', '#d24072', '#26242a', '#ff923f', '#92d24e'];
      for (let y = 10; y < h; y += 14) {
        // Concrete tier shadow
        g.fillStyle = 'rgba(0,0,0,0.34)';
        g.fillRect(0, y + 9, w, 5);
        for (let x = 4; x < w; x += 10) {
          const j = (rng() * 3) | 0;
          g.fillStyle = cols[(rng() * cols.length) | 0];
          g.fillRect(x + j, y, 7, 9);
          g.fillStyle = rng() < 0.5 ? '#c89268' : '#7b5036';
          g.fillRect(x + j + 1, y - 4, 5, 4);
          if (rng() < 0.09) {
            // Cheering scarf / flag
            g.fillStyle = '#ffd27a';
            g.fillRect(x + j - 1, y - 8, 2, 7);
          }
        }
      }
    },
    8,
    1,
  );

  // 256x256 sunlit desert skyline buildings with lit windows & concrete floors
  const build = makeTex(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = '#b79779';
      g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(65,45,35,0.22)';
      for (let y = 0; y < h; y += 32) {
        g.fillRect(0, y, w, 3);
      }
      for (let y = 10; y < h; y += 32) {
        for (let x = 10; x < w; x += 28) {
          const lit = rng() < 0.28;
          g.fillStyle = lit ? '#ffd67a' : '#3d4c5c';
          g.fillRect(x, y, 16, 18);
          g.fillStyle = lit ? 'rgba(255,250,220,0.55)' : 'rgba(255,190,140,0.22)';
          g.fillRect(x + 2, y + 2, 6, 7);
        }
      }
      speckle(g, w, h, 600, ['rgba(0,0,0,0.12)'], 2);
    },
    1,
    1,
  );

  // 256x256 grandstand back facade with steel trusses & sunset-reflecting glass skyboxes
  const teal = makeTex(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = '#534d4a';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#343030';
      for (let x = 0; x < w; x += 32) g.fillRect(x, 0, 5, h);
      for (let y = 0; y < h; y += 52) g.fillRect(0, y, w, 6);
      for (let y = 12; y < h; y += 52) {
        for (let x = 8; x < w; x += 32) {
          const wg = g.createLinearGradient(x, y, x, y + 30);
          wg.addColorStop(0, '#ffd498');
          wg.addColorStop(0.55, '#d27c54');
          wg.addColorStop(1, '#343e4e');
          g.fillStyle = wg;
          g.fillRect(x, y, 20, 30);
          g.fillStyle = 'rgba(255,244,210,0.45)';
          g.fillRect(x + 2, y + 2, 6, 10);
        }
      }
      speckle(g, w, h, 350, ['rgba(0,0,0,0.14)'], 2);
    },
    6,
    1,
  );

  const drawChecker = (g: CanvasRenderingContext2D) => {
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        g.fillStyle = (x + y) % 2 ? '#161218' : '#f6efe2';
        g.fillRect(x * 8, y * 8, 8, 8);
      }
    }
  };

  const checker = makeTex(64, 64, drawChecker, 1, 8);
  const flag = makeTex(64, 64, drawChecker, 1, 1);

  // 128x256 serrated tropical palm frond with golden sun highlights
  const frond = makeTex(
    128,
    256,
    (g) => {
      g.clearRect(0, 0, 128, 256);
      // Leaflets fanning outward along the center spine
      for (let y = 18; y < 244; y += 11) {
        const span = Math.sin(((y - 12) / 236) * Math.PI) * 56;
        g.fillStyle = y < 90 ? '#558732' : '#3d6926';
        g.beginPath();
        g.moveTo(64, y);
        g.lineTo(64 - span, y - 10);
        g.lineTo(64 - span * 0.72, y + 4);
        g.closePath();
        g.fill();

        g.beginPath();
        g.moveTo(64, y);
        g.lineTo(64 + span, y - 10);
        g.lineTo(64 + span * 0.72, y + 4);
        g.closePath();
        g.fill();
      }
      g.strokeStyle = '#739f42';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(64, 256);
      g.lineTo(64, 6);
      g.stroke();
    },
    1,
    1,
  );

  const drawBanner = (label: string, fontSize: number) =>
    makeTex(
      512,
      160,
      (g, w, h) => {
        const bg = g.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#dfd2bc');
        bg.addColorStop(1, '#baa78a');
        g.fillStyle = bg;
        g.fillRect(0, 0, w, h);

        // Top/bottom miniature checker strip
        for (let x = 0; x < w; x += 16) {
          g.fillStyle = ((x / 16) | 0) % 2 ? '#1a1518' : '#f4ece0';
          g.fillRect(x, 0, 16, 12);
          g.fillRect(x, h - 12, 16, 12);
        }

        g.strokeStyle = '#382f26';
        g.lineWidth = 6;
        g.strokeRect(4, 14, w - 8, h - 28);
        g.fillStyle = '#18120e';
        g.font = `900 ${fontSize}px Impact,Arial Black,sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(label, w / 2, h / 2 + 5);
        speckle(g, w, h, 500, ['rgba(0,0,0,0.12)'], 2);
      },
      1,
      1,
    );

  const signStart = drawBanner('START', 112);
  const signFinish = drawBanner('FINISH', 96);

  // 128x128 glowing iridescent item cube texture
  const question = makeTex(
    128,
    128,
    (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, w, h);
      gr.addColorStop(0, '#ffd44a');
      gr.addColorStop(0.5, '#ff73b6');
      gr.addColorStop(1, '#58ccff');
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);

      g.strokeStyle = 'rgba(255,255,255,0.92)';
      g.lineWidth = 8;
      g.strokeRect(4, 4, w - 8, h - 8);
      g.strokeStyle = 'rgba(30,10,45,0.35)';
      g.lineWidth = 3;
      g.strokeRect(11, 11, w - 22, h - 22);

      g.fillStyle = 'rgba(25,10,40,0.45)';
      g.font = 'bold 88px Arial Black,Impact,sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('?', w / 2 + 3, h / 2 + 7);
      g.fillStyle = '#fff';
      g.fillText('?', w / 2, h / 2 + 4);
    },
    1,
    1,
  );

  const glow = makeTex(
    128,
    128,
    (g, w, h) => {
      const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      r.addColorStop(0, 'rgba(255,250,220,1)');
      r.addColorStop(0.14, 'rgba(255,220,150,.9)');
      r.addColorStop(0.42, 'rgba(255,150,70,.35)');
      r.addColorStop(1, 'rgba(255,120,60,0)');
      g.fillStyle = r;
      g.fillRect(0, 0, w, h);
    },
    1,
    1,
  );

  const leo = makeTex(
    128,
    128,
    (g, w, h) => {
      g.fillStyle = '#d48d2f';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 95; i++) {
        const x = rng() * w;
        const y = rng() * h;
        const rad = 3.2 + rng() * 2.5;
        g.fillStyle = '#8b4616';
        g.beginPath();
        g.arc(x, y, rad, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = '#1e120a';
        g.lineWidth = 2.4;
        g.beginPath();
        g.arc(x, y, rad, 0.5, 5.2);
        g.stroke();
      }
    },
    1,
    1,
  );

  // Light heather-grey hoodie with subtle pink emblem crest (like scooter rider)
  const hoodieGrey = makeTex(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = '#bebbb8';
      g.fillRect(0, 0, w, h);
      speckle(g, w, h, 2400, ['rgba(255,255,255,0.14)', 'rgba(90,85,82,0.12)'], 2);
      // Soft pink chest crest motif
      g.strokeStyle = 'rgba(232, 138, 162, 0.72)';
      g.lineWidth = 5;
      g.beginPath();
      g.arc(w * 0.5, h * 0.44, 34, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = 'rgba(232, 138, 162, 0.65)';
      g.font = 'bold 28px Georgia,serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('OX', w * 0.5, h * 0.44);
      // Hoodie pocket seam
      g.fillStyle = 'rgba(70,66,64,0.22)';
      g.fillRect(w * 0.25, h * 0.68, w * 0.5, 6);
    },
    1,
    1,
  );

  // Black long-sleeve tee with fiery crimson/orange chest graphic (like moose rider)
  const flameTee = makeTex(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = '#161519';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 18; i++) {
        const fx = w * 0.22 + rng() * w * 0.56;
        const fy = h * 0.58 - rng() * 34;
        const fh = 32 + rng() * 54;
        const gr = g.createLinearGradient(fx, fy, fx, fy - fh);
        gr.addColorStop(0, 'rgba(180,32,20,0.85)');
        gr.addColorStop(0.55, 'rgba(236,96,28,0.75)');
        gr.addColorStop(1, 'rgba(255,180,60,0)');
        g.fillStyle = gr;
        g.beginPath();
        g.moveTo(fx - 12, fy);
        g.quadraticCurveTo(fx - 4, fy - fh * 0.6, fx, fy - fh);
        g.quadraticCurveTo(fx + 6, fy - fh * 0.5, fx + 12, fy);
        g.closePath();
        g.fill();
      }
    },
    1,
    1,
  );

  // Smooth shaded seal fur with soft cream-silver coat and mottled spots
  const sealFur = makeTex(
    256,
    256,
    (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#dad3ca');
      gr.addColorStop(0.55, '#cdc4ba');
      gr.addColorStop(1, '#aea499');
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
      speckle(g, w, h, 3600, ['rgba(255,250,242,0.18)', 'rgba(130,120,112,0.16)'], 2);
      for (let i = 0; i < 24; i++) {
        g.fillStyle = 'rgba(128,118,110,0.14)';
        g.beginPath();
        g.ellipse(rng() * w, rng() * h, 6 + rng() * 10, 4 + rng() * 8, rng() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
    },
    1,
    1,
  );

  // Coarse bristled dark brown boar hide
  const boarFur = makeTex(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = '#473123';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 4200; i++) {
        const x = rng() * w;
        const y = rng() * h;
        g.strokeStyle = rng() < 0.5 ? 'rgba(28,18,12,0.45)' : 'rgba(96,68,46,0.38)';
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + (rng() - 0.5) * 4, y + 6 + rng() * 5);
        g.stroke();
      }
    },
    2,
    2,
  );

  // Rich dark espresso moose coat
  const mooseFur = makeTex(
    256,
    256,
    (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#4d3a2f');
      gr.addColorStop(0.6, '#392a21');
      gr.addColorStop(1, '#261b15');
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 3600; i++) {
        const x = rng() * w;
        const y = rng() * h;
        g.strokeStyle = rng() < 0.5 ? 'rgba(20,12,8,0.36)' : 'rgba(92,70,54,0.28)';
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + (rng() - 0.5) * 3, y + 5 + rng() * 4);
        g.stroke();
      }
    },
    2,
    2,
  );

  const stripe = makeTex(
    64,
    64,
    (g, w, h) => {
      g.fillStyle = '#3d5fc4';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#f2efe6';
      g.fillRect(0, 26, w, 6);
    },
    1,
    1,
  );

  const groveTee = makeTex(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = '#f4f2ec';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#141416';
      g.save();
      g.translate(w * 0.5, h * 0.42);
      g.beginPath();
      g.arc(-6, -42, 11, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.moveTo(-12, -50);
      g.lineTo(-20, -64);
      g.lineTo(-4, -52);
      g.fill();
      g.beginPath();
      g.moveTo(-14, -32);
      g.lineTo(12, -32);
      g.lineTo(4, 14);
      g.lineTo(-18, 12);
      g.closePath();
      g.fill();
      g.lineWidth = 7;
      g.strokeStyle = '#141416';
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(4, -26);
      g.lineTo(28, -48);
      g.lineTo(54, -76);
      g.stroke();
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(-4, -28);
      g.lineTo(18, -42);
      g.stroke();
      g.lineWidth = 10;
      g.beginPath();
      g.moveTo(-10, 10);
      g.lineTo(-26, 36);
      g.lineTo(-6, 56);
      g.stroke();
      g.beginPath();
      g.moveTo(2, 8);
      g.lineTo(26, -2);
      g.lineTo(22, 26);
      g.stroke();
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(-16, 6);
      g.quadraticCurveTo(-34, 2, -36, -12);
      g.stroke();
      g.restore();

      g.fillStyle = '#1e1c1a';
      g.textAlign = 'center';
      g.font = 'bold 21px Georgia, "Times New Roman", serif';
      g.fillText('Château Marmont', w / 2, h * 0.78);
      g.font = 'bold 17px Georgia, "Times New Roman", serif';
      g.fillText('Hollywood', w / 2, h * 0.89);
    },
    1,
    1,
  );

  // Corner directional warning chevron sign
  const chevron = makeTex(
    128,
    128,
    (g, w, h) => {
      g.fillStyle = '#1d1822';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#ffd27a';
      g.lineWidth = 6;
      g.strokeRect(4, 4, w - 8, h - 8);
      g.fillStyle = '#ff9838';
      g.beginPath();
      g.moveTo(30, 22);
      g.lineTo(74, 22);
      g.lineTo(104, 64);
      g.lineTo(74, 106);
      g.lineTo(30, 106);
      g.lineTo(60, 64);
      g.closePath();
      g.fill();
    },
    1,
    1,
  );

  // Mario Kart-style showcase turntable pedestal surface
  const pedestal = makeTex(
    256,
    256,
    (g, w, h) => {
      const cx = w / 2;
      const cy = h / 2;
      const gr = g.createRadialGradient(cx, cy, 12, cx, cy, 128);
      gr.addColorStop(0, '#463156');
      gr.addColorStop(0.65, '#2b1b38');
      gr.addColorStop(0.92, '#1d1128');
      gr.addColorStop(1, '#ffd27a');
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);

      // Subtle concentric rings + checkered rim ticks
      g.strokeStyle = 'rgba(255, 210, 122, 0.35)';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(cx, cy, 88, 0, Math.PI * 2);
      g.stroke();

      g.strokeStyle = 'rgba(255, 210, 122, 0.72)';
      g.lineWidth = 5;
      g.beginPath();
      g.arc(cx, cy, 118, 0, Math.PI * 2);
      g.stroke();

      g.fillStyle = 'rgba(255, 210, 122, 0.45)';
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        g.save();
        g.translate(cx + Math.cos(a) * 103, cy + Math.sin(a) * 103);
        g.rotate(a);
        g.fillRect(-4, -3, 8, 6);
        g.restore();
      }
    },
    1,
    1,
  );

  return {
    asphalt,
    asphaltRoughness,
    kerb,
    sand,
    wall,
    crowd,
    build,
    teal,
    checker,
    flag,
    frond,
    signStart,
    signFinish,
    question,
    glow,
    leo,
    hoodieGrey,
    flameTee,
    sealFur,
    boarFur,
    mooseFur,
    stripe,
    groveTee,
    chevron,
    pedestal,
    dispose: () => {
      for (const t of created) t.dispose();
    },
  };
}

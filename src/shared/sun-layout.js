'use strict';
/**
 * Posição dos raios (ferramentas) em volta do ícone.
 * - Com espaço livre em volta: distribui por igual no círculo inteiro (o "sol completo").
 * - Perto de borda/canto: mede qual pedaço do círculo cabe na tela e espalha por todo ele.
 * Só encavala quando realmente não há lugar (pedaço livre pequeno demais para tantas ferramentas).
 * Ângulos em radianos, no sistema da tela (0 = direita, π/2 = para baixo).
 */
(function (root) {
  const DEG = Math.PI / 180;

  /**
   * @param n quantidade de ferramentas
   * @param space { left, right, up, down } distância (px) do centro do ícone até cada borda da tela; null = sem limite
   * @param radius distância do centro até cada ferramenta
   * @param half meio tamanho do botão da ferramenta (+ folga)
   */
  function toolAngles(n, space, radius = 105, half = 31) {
    if (n <= 0) return [];
    const fits = (deg) => {
      if (!space) return true;
      const x = radius * Math.cos(deg * DEG);
      const y = radius * Math.sin(deg * DEG);
      return x + half <= space.right && -x + half <= space.left && y + half <= space.down && -y + half <= space.up;
    };
    const ok = [];
    for (let d = 0; d < 360; d++) ok.push(fits(d));

    // círculo inteiro livre: distribui por igual, começando no topo
    if (ok.every(Boolean)) {
      return Array.from({ length: n }, (_, i) => (-90 + (360 / n) * i) * DEG);
    }

    // maior trecho contínuo livre (o círculo é "dar a volta": 359° encosta no 0°)
    let best = { start: 0, len: 0 };
    for (let s = 0; s < 360; s++) {
      if (!ok[s] || ok[(s + 359) % 360]) continue; // começa um trecho aqui
      let len = 0;
      while (len < 360 && ok[(s + len) % 360]) len++;
      if (len > best.len) best = { start: s, len };
    }
    if (best.len === 0) {
      // nenhum lugar cabe inteiro (tela minúscula): usa o lado com mais espaço
      const dir = Math.atan2((space.down || 0) - (space.up || 0), (space.right || 0) - (space.left || 0)) / DEG;
      best = { start: Math.round(dir) - 45, len: 90 };
    }
    const arc = best.len - 1;
    const angles =
      n === 1
        ? [best.start + arc / 2]
        : Array.from({ length: n }, (_, i) => best.start + (arc / (n - 1)) * i);
    // mesma ordem do sol completo: a primeira ferramenta fica mais em cima (empate: da esquerda para a direita)
    return angles
      .map((d) => d * DEG)
      .sort((a, b) => Math.sin(a) - Math.sin(b) || Math.cos(a) - Math.cos(b));
  }

  /** Menor distância entre dois botões (para saber se encavalam). */
  function minGap(angles, radius = 105) {
    let min = Infinity;
    for (let i = 0; i < angles.length; i++) {
      for (let j = i + 1; j < angles.length; j++) {
        const dx = radius * (Math.cos(angles[i]) - Math.cos(angles[j]));
        const dy = radius * (Math.sin(angles[i]) - Math.sin(angles[j]));
        min = Math.min(min, Math.hypot(dx, dy));
      }
    }
    return min;
  }

  /**
   * Escolhe também o comprimento dos raios: se no raio normal os botões ficariam encostados
   * (canto da tela, muitas ferramentas), estica os raios até o máximo que cabe na janela do sol.
   */
  function layout(n, space, { radius = 105, maxRadius = 123, button = 54 } = {}) {
    let best = null;
    for (let r = radius; r <= maxRadius; r += 6) {
      const angles = toolAngles(n, space, r);
      const gap = n > 1 ? minGap(angles, r) : Infinity;
      if (!best || gap > best.gap) best = { angles, radius: r, gap };
      if (gap >= button + 8) return { angles, radius: r };
    }
    return { angles: best.angles, radius: best.radius };
  }

  const api = { toolAngles, minGap, layout };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SunLayout = api;
})(typeof window !== 'undefined' ? window : globalThis);

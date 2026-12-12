// Parser met een bevestigde rollenlijst als enige bron van waarheid.
(function (g) {
  const L = "\\p{L}", TITLE = "(?:mevr\\.?|mevrouw|meneer|mijnheer|dhr\\.?)";
  const NAME = `(?:${TITLE} )?${L}[${L}'’\\-]*(?: (?:van|de|der|den|v\\.)(?: ${L}+)?| \\p{Lu}[${L}'’\\-]+| \\d)*`;
  const NUM = "(?:een|twee|drie|vier|vijf|zes|zeven|acht|negen|tien|elf|twaalf|dertien|veertien|vijftien)";
  const HEAD = [/^\d{1,2}\s?\. [^\p{Ll}]{3,}(\(.*)?$/u, /^(ACT|SCENE|SCÈNE|AKTE|BEDRIJF)\b/,
    new RegExp(`^${NUM}(?: ${NUM}| slot)?(?::.*)?$`, "i")];
  const RE = {
    colon: new RegExp(`^(${NAME})\\s*(\\([^)]*\\))?\\s*[:;]+\\s*(.*)$`, "iu"),
    period: new RegExp(`^(\\p{Lu}[${L} ]{1,30}?)\\s*(\\([^)]*\\))?\\.(?: (.*))?$`, "u"),
    caps: /^(\p{Lu}{2,}(?: (?:\p{Lu}{2,}|\d))?)(?![\p{L}])\s*(\([^)]*\))?\s*(.*)$/u,
    space: new RegExp(`^((?:${TITLE} )?(?:[Vv]an )?${L}{3,})\\.?\\s*(\\([^)]*\\))?\\s+(?=[\\p{Lu}('‘.…])(.*)$`, "iu")
  };
  const STOP = new Set("aan al als ben bij daar dames dan dat deze die dit door een eens geen heeft het hier hij hoe iemand ik jij kijk kom komt maar meer met mijn met niet niets nou ook omdat over toen van voor was wat waar wil zal zij zijn luister hedenmorgen jingle".split(" "));
  const clean = s => s.replace(/\r/g, "").replace(/[\t ]+/g, " ").trim();
  const toLines = t => String(t).split("\n").map(clean).filter(l => !/^\d{1,3}$/.test(l));
  const nice = s => s.toLowerCase().replace(/(^| )(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

  // Kies de opmaak die het vaakst op dezelfde namen terugkomt.
  function detect(text, forced) {
    const lines = toLines(text);
    const results = Object.keys(RE).map(style => {
      const c = new Map();
      for (const l of lines) {
        const m = l.match(RE[style]);
        if (!m || m[1].split(" ").length > 3 || HEAD.some(r => r.test(l))) continue;
        const k = m[1].toLowerCase();
        c.set(k, (c.get(k) || 0) + 1);
      }
      const names = [...c].filter(e => e[1] >= 3 && !(style === "space" && STOP.has(e[0]))).sort((a, b) => b[1] - a[1]);
      const score = names.reduce((s, e) => s + e[1], 0) * (style === "space" ? 0.3 : 1);
      return { style, names, score };
    });
    const best = forced && forced !== "auto"
      ? results.find(r => r.style === forced)
      : results.sort((a, b) => b.score - a.score)[0];
    return { style: best.style, roster: best.names.map(e => nice(e[0])).join("\n") };
  }

  // Rollenlijst: één per regel, "Naam = andere schrijfwijze, ..."
  function readRoster(roster) {
    const map = new Map();
    for (const row of roster.split("\n")) {
      const [name, alias = ""] = row.split("=").map(s => s.trim());
      if (!name) continue;
      for (const a of [name, ...alias.split(",")]) if (a.trim()) map.set(a.trim().toLowerCase(), name);
    }
    return map;
  }

  function distance(a, b) {
    let p = [...Array(b.length + 1).keys()];
    for (let i = 1; i <= a.length; i++) {
      const c = [i];
      for (let j = 1; j <= b.length; j++)
        c[j] = Math.min(c[j - 1] + 1, p[j] + 1, p[j - 1] + (a[i - 1] !== b[j - 1]));
      p = c;
    }
    return p[b.length];
  }

  function parse(text, roster, style, title) {
    const map = readRoster(roster);
    const alt = [...map.keys()].sort((a, b) => b.length - a.length)
      .map(a => a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
    const known = new RegExp(`^(${alt})(?![\\p{L}\\d])\\s*(\\([^)]*\\)?)?\\s*([:;.]*)\\s*(.*)$`, "iu");

    function speaker(l) {
      const m = l.match(known);
      if (m) {
        const [, raw, dir = "", punct, rest] = m;
        const alone = !rest && !dir;
        const ok = style === "colon" ? /[:;]/.test(punct) || alone
          : style === "period" ? punct.includes(".") || alone
          : style === "caps" ? raw === raw.toUpperCase()
          : alone || /^[\p{Lu}('‘.…]/u.test(rest) || punct !== "";
        if (ok) return { role: map.get(raw.toLowerCase()), rest: `${dir} ${rest}`.trim() };
      }
      // OCR-fouten ("heatheliff:") alleen herstellen bij een dubbelepunt
      const f = style === "colon" && l.match(RE.colon);
      if (f) for (const [a, role] of map)
        if (a.length > 4 && distance(a, f[1].toLowerCase()) <= 2)
          return { role, rest: `${f[2] || ""} ${f[3]}`.trim() };
      return null;
    }

    const scenes = [{ titel: "Voorwerk", blokken: [] }];
    let role = null, buf = [], doubt = false, open = 0;
    const blocks = () => scenes[scenes.length - 1].blokken;
    function flush() {
      const t = buf.join(" ").replace(/(\p{L})- (\p{Ll})/gu, "$1$2").trim();
      buf = [];
      if (!t) return;
      for (let part of t.split(/(\([^()]*\)|\[[^\]]*\]|\*[^*]+\*)/)) {
        part = part.trim();
        if (!part || /^[.,;:!?…]+$/.test(part)) continue;
        const regie = /^[(\[*]/.test(part) || !role;
        blocks().push(regie
          ? { type: "regie", tekst: part.replace(/^[(\[*]|[)\]*]$/g, "").trim() }
          : { type: "dialoog", personage: role, tekst: part, ...(doubt && { twijfel: true }) });
      }
      doubt = false;
    }

    for (const l of toLines(text)) {
      if (!l) { // witregel na tekst = regie, enkel bij "naam:"-opmaak
        if (style === "colon" && buf.length && !open) { flush(); role = null; }
        continue;
      }
      if (!open && HEAD.some(r => r.test(l))) {
        flush(); role = null;
        scenes.push({ titel: l, blokken: [] });
        continue;
      }
      const s = speaker(l);
      if (s) { flush(); role = s.role; open = 0; if (s.rest) buf.push(s.rest); }
      else {
        if (/^\(/.test(l) && !open) flush();
        // Lijkt op een onbekende spreker: markeren in plaats van stil toewijzen
        const u = l.match(RE[style]);
        if (role && u && u[1].split(" ").length <= 2 && style !== "space" && style !== "period") doubt = true;
        buf.push(l);
      }
      open = Math.max(0, open + (l.match(/\(/g) || []).length - (l.match(/\)/g) || []).length);
      if (!open && /^\(.*\)$/.test(buf.join(" "))) flush();
    }
    flush();
    return { titel: title, personages: [...new Set(map.values())], scenes: scenes.filter(s => s.blokken.length) };
  }

  g.TekstParser = { detect, parse };
})(typeof window !== "undefined" ? window : globalThis);

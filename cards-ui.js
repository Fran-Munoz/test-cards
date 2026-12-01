// Pantalla de la carta. Aparece al ganar: pide nombre e Instagram, sortea la
// carta y deja guardarla o compartirla. El dibujo de la carta está en cards.js.

(function () {
  const modal = document.getElementById("cardmodal");
  const openBtn = document.getElementById("btn-card");
  const againBtn = document.getElementById("btn-again");
  if (!modal || !openBtn || !againBtn || !window.FSCards) return;

  const STORAGE_KEY = "fs-jugador";
  const RARITY_LABEL = {
    normal: "Normal",
    shiny: "Shiny · Especial",
    holo: "Holo · Rara",
    animated: "Animada · Súper rara",
  };
  const DOWNLOAD_ICON = `
    <svg viewBox="0 0 9 10" aria-hidden="true">
      <rect x="3" y="0" width="3" height="3" />
      <rect x="1" y="3" width="7" height="1" />
      <rect x="2" y="4" width="5" height="1" />
      <rect x="3" y="5" width="3" height="1" />
      <rect x="4" y="6" width="1" height="1" />
      <rect x="0" y="7" width="1" height="1" />
      <rect x="8" y="7" width="1" height="1" />
      <rect x="0" y="8" width="9" height="1" />
    </svg>`;

  const isIOS =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(navigator.userAgent);

  let view = null; // carta que se está mostrando
  const images = {}; // imágenes ya generadas

  const track = (name) => window.track && window.track(name);

  /* ---------------- Datos del jugador ---------------- */

  function loadPlayer() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    } catch (e) {
      return {};
    }
  }

  function savePlayer(player) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(player));
    } catch (e) {}
  }

  function cleanName(text) {
    return text
      .replace(/[^A-Za-z0-9ÁÉÍÓÚÑÜáéíóúñü ._-]/g, "")
      .trim()
      .slice(0, 21);
  }

  // Acepta "@usuario", "instagram.com/usuario" o solo "usuario"
  function cleanHandle(text) {
    return text
      .trim()
      .replace(/^https?:\/\//i, "")
      .replace(/^(www\.)?instagram\.com\//i, "")
      .replace(/[/?#].*$/, "")
      .replace(/^@+/, "")
      .toLowerCase()
      .replace(/[^a-z0-9._]/g, "")
      .slice(0, 30);
  }

  /* ---------------- Abrir y cerrar ---------------- */

  function openModal() {
    modal.classList.remove("hidden");
    showForm();
  }

  function closeModal(playAgain) {
    if (view) view.destroy();
    view = null;
    modal.classList.add("hidden");
    modal.innerHTML = "";
    if (playAgain) againBtn.click();
  }

  /* ---------------- Paso 1: formulario ---------------- */

  function showForm() {
    modal.innerHTML = `
      <div class="box">
        <div class="box-head">Tus datos para la carta</div>
        <div class="box-body">
          <label for="player-name">Tu nombre</label>
          <input id="player-name" maxlength="21" autocomplete="name" />
          <label for="player-ig">Tu Instagram</label>
          <input id="player-ig" maxlength="30" placeholder="@tu_usuario"
            autocapitalize="none" autocorrect="off" spellcheck="false" />
          <small>Para etiquetarte cuando la compartas. Es opcional.</small>
          <div class="msg" id="form-msg"></div>
          <div class="stack">
            <button class="fs-btn" id="btn-deal" type="button">Sacar mi carta</button>
            <button class="fs-btn ghost" id="btn-cancel" type="button">Volver</button>
          </div>
        </div>
      </div>`;

    const nameInput = modal.querySelector("#player-name");
    const igInput = modal.querySelector("#player-ig");
    const msg = modal.querySelector("#form-msg");

    const saved = loadPlayer();
    nameInput.value = saved.name || "";
    igInput.value = saved.ig || "";

    function submit() {
      const name = cleanName(nameInput.value);
      if (!name) {
        msg.textContent = "Escribe tu nombre";
        nameInput.focus();
        return;
      }
      const ig = cleanHandle(igInput.value);
      savePlayer({ name, ig });
      // Sin Instagram, la carta usa el nombre como usuario
      showCard(
        name,
        ig || cleanHandle(name.replace(/ /g, "_")) || "free_spirit",
      );
    }

    modal.querySelector("#btn-deal").onclick = submit;
    modal.querySelector("#btn-cancel").onclick = () => closeModal(false);
    [nameInput, igInput].forEach((input) =>
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") submit();
      }),
    );
    setTimeout(() => nameInput.focus(), 50);
  }

  /* ---------------- Paso 2: la carta ---------------- */

  let session = 0; // cambia con cada carta; sirve para cancelar preparativos viejos

  function showCard(name, username) {
    const card = FSCards.roll({ username, name, pity: FSCards.pity() });
    FSCards.save(card);
    track("carta-" + card.rarity);

    const special = card.rarity !== "normal";
    const animated = card.rarity === "animated" || special;
    const mySession = ++session;

    modal.innerHTML = `
      <div class="box">
        <div class="box-head">Certificado de espíritu libre</div>
        <div class="box-body">
          <p class="rarity">${RARITY_LABEL[card.rarity] || ""}</p>
          <div class="slot"></div>
          <p class="hint">Toca la carta para girarla</p>
          <div class="row">
            <button class="fs-btn" id="btn-save" type="button">${DOWNLOAD_ICON}<span>Descargar</span></button>
            <button class="fs-btn" id="btn-share" type="button">Compartir</button>
          </div>
          <div class="pop hidden" id="dl-sheet" role="dialog" aria-modal="true">
            <div class="pop-box">
              <p class="pop-title">${special ? "Tu carta es especial" : "Descargar tu carta"}</p>
              <p class="pop-sub">Elige una opción<br />Se guardan 2 imágenes: frente y reverso</p>
              <button class="fs-btn" data-kind="jpg" type="button"></button>
              ${special ? '<button class="fs-btn gif" data-kind="gif" type="button"></button>' : ""}
              <div class="msg" id="pop-msg"></div>
              <button class="fs-btn ghost" id="pop-close" type="button">Cerrar</button>
            </div>
          </div>
          <div class="stack">
            <button class="fs-btn ghost" id="btn-replay" type="button">Jugar de nuevo</button>
          </div>
          <div class="msg" id="card-msg"></div>
        </div>
      </div>`;

    view = FSCards.mount(modal.querySelector(".slot"), card, { scale: 3 });
    const msg = modal.querySelector("#card-msg");
    const sheet = modal.querySelector("#dl-sheet");
    const popMsg = modal.querySelector("#pop-msg");
    const shareBtn = modal.querySelector("#btn-share");

    /* Todo se prepara de antemano. Al tocar un botón el archivo ya está listo y
       se entrega en el mismo instante: si hubiera que esperar, el celular
       perdería el permiso de descarga y el primer toque no guardaría nada. */
    const ready = {}; // clave → Blob listo
    let vprog = 0; // avance de la grabación del video (0 a 1)
    const failed = {};
    const alive = () => session === mySession && !modal.classList.contains("hidden");
    let queue = Promise.resolve();
    function prepare(key, make) {
      queue = queue.then(async () => {
        if (!alive()) return;
        try {
          ready[key] = await make();
        } catch (e) {
          failed[key] = true;
        }
        if (alive()) refresh();
      });
    }
    const still = (side, format) => () =>
      FSCards.toBlob(card, { side, format, story: false });
    prepare("jpg-front", still("front", "jpeg"));
    prepare("jpg-back", still("back", "jpeg"));
    // foto para historias: las normales se comparten como JPG
    prepare("story-front", () => FSCards.toBlob(card, { side: "front", format: "jpeg" }));
    prepare("story-back", () => FSCards.toBlob(card, { side: "back", format: "jpeg" }));
    if (animated) {
      // primero el video (es lo que se comparte), después los GIF
      if (FSCards.videoSupported())
        prepare("video", () =>
          FSCards.recordVideo(card, {
            side: "front",
            seconds: 15,
            onProgress: (v) => {
              vprog = v;
              if (alive()) refresh();
            },
          }),
        );
      else failed.video = true;
      prepare("gif-front", () => FSCards.toGif(card, { side: "front" }));
      prepare("gif-back", () => FSCards.toGif(card, { side: "back" }));
    }

    const KINDS = {
      jpg: { label: "JPG · imagen", keys: ["jpg-front", "jpg-back"] },
      gif: { label: "GIF · se mueve", keys: ["gif-front", "gif-back"] },
    };
    const have = (keys) => keys.every((k) => ready[k]);
    const broke = (keys) => keys.some((k) => failed[k]);

    // Mantiene al día los textos y el estado de los botones
    function refresh() {
      sheet.querySelectorAll("[data-kind]").forEach((b) => {
        const k = KINDS[b.dataset.kind];
        const ok = have(k.keys);
        b.disabled = !ok;
        b.textContent =
          k.label + (ok ? "" : broke(k.keys) ? " · no disponible" : " · preparando…");
      });
      // Compartir: las especiales van como video (si el navegador puede) para no perder los efectos
      const saveBtn = modal.querySelector("#btn-save");
      if (!special) {
        const rd = have(KINDS.jpg.keys);
        saveBtn.disabled = !rd;
        saveBtn.lastElementChild.textContent = rd ? "Descargar" : "Preparando…";
      }
      const useVideo = animated && !failed.video;
      const key = useVideo ? "video" : "story-" + view.side;
      const ok = !!ready[key] || (useVideo && failed.video && !!ready["story-" + view.side]);
      shareBtn.disabled = !ok;
      shareBtn.textContent = ok ? "Compartir" : "Preparando para compartir…";
      shareBtn.classList.toggle("busy", !ok);
      // la barra de avance se llena mientras se graba el video
      const pct = ok ? 0 : useVideo ? Math.round(vprog * 100) : 0;
      shareBtn.style.background = pct
        ? "linear-gradient(90deg, #c8372d " + pct + "%, #1b1b1d " + pct + "%)"
        : "";
    }
    refresh();
    const sideTimer = setInterval(() => {
      if (!alive()) return clearInterval(sideTimer);
      refresh();
    }, 400);

    // El aviso sale donde esté el usuario: en el cuadro de descarga si está abierto
    const target = () => (sheet.classList.contains("hidden") ? msg : popMsg);
    const ok = (text) => {
      const m = target();
      m.className = "msg ok";
      m.textContent = "✓ " + text;
    };
    const err = (text) => {
      const m = target();
      m.className = "msg";
      m.textContent = text;
    };

    // Descargar: abre el cuadro de formatos encima de la carta.
    // Queda abierto: se puede guardar las veces que se quiera.
    function saveKind(kind, out) {
      const keys = KINDS[kind].keys;
      if (!have(keys)) return;
      track("carta-descargo");
      track("carta-descargo-" + kind);
      const files = keys.map((k, i) => ({
        blob: ready[k],
        name: FSCards.fileName(card, { side: i ? "back" : "front", blob: ready[k] }),
      }));
      deliver(files, out, ok, err);
    }
    modal.querySelector("#btn-save").onclick = () => {
      // Carta normal: baja directo en JPG (frente y reverso), sin preguntar nada
      if (!special) return saveKind("jpg", msg);
      popMsg.textContent = "";
      sheet.classList.remove("hidden");
      refresh();
    };
    modal.querySelector("#pop-close").onclick = () => sheet.classList.add("hidden");
    sheet.addEventListener("click", (e) => {
      if (e.target === sheet) sheet.classList.add("hidden");
    });
    sheet.querySelectorAll("[data-kind]").forEach((b) => {
      b.onclick = () => saveKind(b.dataset.kind, popMsg);
    });

    // Compartir en historias: un solo archivo (video en las especiales)
    shareBtn.onclick = () => {
      const useVideo = animated && !failed.video;
      const key = useVideo ? "video" : "story-" + view.side;
      const blob = ready[key];
      if (!blob) return;
      track("carta-compartio");
      const side = useVideo ? "front" : view.side;
      const name = FSCards.fileName(card, { side, blob });
      shareOne({ blob, name }, card, msg, ok, err);
    };
    modal.querySelector("#btn-replay").onclick = () => closeModal(true);
  }

  /* ---------------- Guardar y compartir ---------------- */

  function download(file) {
    const url = URL.createObjectURL(file.blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    // el enlace queda vivo un minuto: si se borra antes, Android no alcanza a guardar
    setTimeout(() => {
      link.remove();
      URL.revokeObjectURL(url);
    }, 60000);
  }

  // Muestra las imágenes grandes para guardarlas manteniendo el dedo encima
  function showImages(files) {
    const urls = files.map((f) => URL.createObjectURL(f.blob));
    const overlay = document.createElement("div");
    overlay.className = "image-view";
    overlay.innerHTML =
      '<div class="imgs">' +
      urls.map((u) => `<img src="${u}" alt="Tu carta" />`).join("") +
      "</div><div>Mantén presionada cada imagen<br />y elige «Guardar» o «Descargar imagen»</div>" +
      '<button class="fs-btn" type="button">Cerrar</button>';
    overlay.querySelector("button").onclick = () => {
      overlay.remove();
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
    document.body.appendChild(overlay);
  }

  // Entrega varios archivos (frente y reverso) en una sola acción.
  // Se llama directo desde el toque del botón, sin esperas de por medio.
  function deliver(files, msg, ok, err) {
    const names = files.length > 1 ? "Frente y reverso" : "Imagen";
    const list = files.map(
      (f) => new File([f.blob], f.name, { type: f.blob.type }),
    );

    // iPhone: el menú de compartir tiene "Guardar imagen", que las deja en Fotos
    if (isIOS) {
      if (navigator.canShare && navigator.canShare({ files: list })) {
        navigator
          .share({ files: list })
          .then(() => ok(names + " enviadas al menú de guardado"))
          .catch((e) => {
            if (e && e.name === "AbortError") msg.textContent = "";
            else showImages(files);
          });
      } else showImages(files);
      return;
    }

    // Android y computador: dos descargas seguidas
    files.forEach((f, i) => setTimeout(() => download(f), i * 600));
    if (isAndroid) {
      msg.className = "msg ok";
      msg.innerHTML =
        "✓ Descargando " +
        names.toLowerCase() +
        '… ¿no aparecen en tu galería? <u id="see-image" style="cursor:pointer">Ver imágenes</u>';
      msg.querySelector("#see-image").onclick = () => showImages(files);
    } else {
      ok("Guardadas en tus descargas: " + names.toLowerCase());
    }
  }

  function shareOne(file, card, msg, ok, err) {
    const f = new File([file.blob], file.name, { type: file.blob.type });
    const data = {
      files: [f],
      title: "Mi carta Free Spirits",
      text: "¡Soy espíritu libre! " + card.serial,
    };
    if (navigator.canShare && navigator.canShare(data)) {
      navigator
        .share(data)
        .then(() => ok("Listo para compartir"))
        .catch((e) => {
          if (e && e.name === "AbortError") msg.textContent = "";
          else {
            download(file);
            ok("Guardado en tus descargas");
          }
        });
      return;
    }
    download(file);
    ok("Guardado en tus descargas: súbelo a tu historia");
  }

  openBtn.addEventListener("click", openModal);
})();

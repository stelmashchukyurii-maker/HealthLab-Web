import { CARBS, TZ, el, local, say, today } from "./time.js";
import { drawChart } from "./chart.js";

const $ = id => document.getElementById(id);
const PROJECT = "HEALTHLAB", BUCKET = "healthlab-event-photos";
const MAX_PHOTOS = 3, MAX_BYTES = 8 * 1024 * 1024, MAX_SIDE = 1024;

export function createChat({ db, url, key, onError, openDay, onSaved }) {
  let sending = false, photos = [], retry = null;

  async function api(name, params = {}, body = null) {
    const { data } = await db.auth.getSession();
    if (!data.session) throw new Error("потрібно увійти знову");
    const target = `${url}/functions/v1/florivo-chat-v1?${new URLSearchParams({ api: name, ...params })}`;
    const res = await fetch(target, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${data.session.access_token}`, apikey: key, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => { throw new Error("немає зв'язку із сервером"); });
    const answer = await res.json().catch(() => null);
    if (!res.ok) throw new Error(answer?.error || `сервер відповів ${res.status}`);
    return answer;
  }

  function turnNode(turn) {
    const at = local(turn.occurred_at);
    const waiting = turn.status === "working" && Date.now() - new Date(turn.occurred_at) < 120000;
    const answer = turn.assistant_text || (waiting ? "Записую…" : "Відповідь не надійшла. Ваш текст збережено.");
    const days = Array.isArray(turn.action_result?.diary_days) ? turn.action_result.diary_days : [];
    const pictures = el("div", { className: "pictures" });
    showPictures(pictures, turn.attachments);
    const chart = turn.action_result?.chart, graph = chart?.day && Array.isArray(chart.metrics) ? el("div", { className: "chart" }) : null;
    if (graph) drawChart(db, graph, chart).then(() => { if (graph.parentElement?.parentElement === $("log").lastElementChild) toEnd(); });
    const eaten = Array.isArray(turn.action_result?.diary_eaten) ? turn.action_result.diary_eaten : [];
    return el("article", { className: "turn" },
      el("div", { className: "mine" }, pictures, el("p", { textContent: turn.user_text }), el("time", { textContent: at.day === today() ? at.time : `${say(at.day, { day: "numeric", month: "short" })} ${at.time}` })),
      el("div", { className: waiting && !turn.assistant_text ? "answer waiting" : "answer" }, el("p", { textContent: answer }), graph, ...eaten.map(id => el("div", { className: "carbs", hidden: true, dataset: { id } })),
        ...days.map(d => el("button", { type: "button", className: "plain", textContent: `У календарі: ${d === today() ? "сьогодні" : say(d, { day: "numeric", month: "long" })}`, onclick: () => openDay(d) }))));
  }

  // The estimate lives in the calendar entry, so a correction made there shows here too.
  async function showCarbs() {
    const boxes = [...$("log").querySelectorAll(".carbs")];
    if (!boxes.length) return;
    const { data, error } = await db.from("hl_timeline_item").select("id,title,carbs,revision").in("id", boxes.map(b => b.dataset.id)).is("deleted_at", null);
    if (error) return onError(`Оцінка вуглеводів не завантажилася: ${error.message}`);
    const byId = new Map(data.map(x => [x.id, x]));
    for (const box of boxes) drawCarbs(box, byId.get(box.dataset.id));
  }

  function drawCarbs(box, item) {
    box.hidden = !item;
    if (!item) return;
    box.replaceChildren(el("span", { textContent: `${item.title}, вуглеводи:` }), el("div", { role: "group", ariaLabel: `Вуглеводи: ${item.title}` },
      ...Object.entries(CARBS).map(([value, [name, grams]]) => el("button", { type: "button", ariaPressed: String(item.carbs === value), onclick: () => setCarbs(box, item, value) }, name, el("small", { textContent: grams })))));
  }

  async function setCarbs(box, item, carbs) {
    if (item.carbs === carbs) return;
    box.querySelectorAll("button").forEach(b => { b.disabled = true; });
    const { data, error } = await db.from("hl_timeline_item").update({ carbs, revision: item.revision + 1, updated_at: new Date().toISOString() })
      .eq("id", item.id).eq("revision", item.revision).select("id,title,carbs,revision");
    if (error) {
      drawCarbs(box, item);
      return onError(`Оцінку не змінено: ${error.message}`);
    }
    onError("");
    // No row back means the entry was changed elsewhere meanwhile: show what it is now.
    if (data.length) drawCarbs(box, data[0]); else await showCarbs();
    onSaved();
  }

  async function showPictures(box, attachments) {
    for (const a of Array.isArray(attachments) ? attachments : []) {
      if (!a?.path) continue;
      const { data } = await db.storage.from(BUCKET).createSignedUrl(a.path, 3600);
      if (data?.signedUrl) box.append(el("img", { src: data.signedUrl, alt: "Фото до повідомлення", loading: "lazy" }));
    }
  }

  const toEnd = () => { $("log").scrollTop = $("log").scrollHeight; };

  async function load() {
    try {
      const turns = await api("history");
      $("log").replaceChildren(...turns.map(turnNode));
      if (!turns.length) $("log").append(el("p", { className: "none", textContent: "Напишіть перше повідомлення, наприклад: «Випив каву» або «Завтра працюю з 7 до 15». Їжу можна просто сфотографувати." }));
      toEnd();
      await showCarbs();
      toEnd();
    } catch (error) {
      onError(`Чат не завантажився: ${error.message}`);
    }
  }

  async function shrink(file) {
    if (!file.type.startsWith("image/")) throw new Error("можна додавати лише фото");
    let image;
    try { image = await createImageBitmap(file); } catch { image = null; }
    if (!image) {
      if (file.size > MAX_BYTES) throw new Error("фото більше 8 МБ");
      return file;
    }
    const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
    const canvas = el("canvas", { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(done => canvas.toBlob(done, "image/jpeg", 0.7));
    return new File([blob], "photo.jpg", { type: "image/jpeg", lastModified: file.lastModified });
  }

  function drawPhotos() {
    $("photos").querySelectorAll("img").forEach(i => URL.revokeObjectURL(i.src));
    $("photos").hidden = !photos.length;
    $("photos").replaceChildren(...photos.map((file, i) => el("button", { type: "button", ariaLabel: "Прибрати фото", onclick: () => { photos.splice(i, 1); retry = null; drawPhotos(); } },
      el("img", { src: URL.createObjectURL(file), alt: "" }))));
  }

  async function upload(id) {
    const { data } = await db.auth.getSession();
    const done = [];
    for (const [i, file] of photos.entries()) {
      const path = `${data.session.user.id}/florivo-chat/${id}/${i + 1}-photo.${file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1]}`;
      const { error } = await db.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: true });
      if (error) throw new Error(`фото не завантажилося: ${error.message}`);
      done.push({ path, mime_type: file.type, name: file.name, size_bytes: file.size, taken_at: new Date(file.lastModified).toISOString() });
    }
    return done;
  }

  async function send(event) {
    event.preventDefault();
    const text = $("text").value.trim();
    if (sending || (!text && !photos.length)) return;
    sending = true;
    $("send").disabled = $("attach").disabled = $("camera").disabled = true;
    onError("");
    // The same id on a repeated try, so the server never stores the message twice.
    const id = retry?.text === text ? retry.id : crypto.randomUUID();
    const pending = turnNode({ status: "working", occurred_at: new Date().toISOString(), user_text: text || "Фото" });
    $("log").querySelector(":scope > .none")?.remove();
    $("log").append(pending);
    $("text").value = "";
    fit();
    toEnd();
    try {
      const attachments = await upload(id);
      const { turn } = await api("send", {}, { project: PROJECT, timezone: TZ, client_request_id: id, text, attachments });
      retry = null;
      photos = [];
      drawPhotos();
      pending.replaceWith(turnNode(turn));
      await showCarbs();
      onSaved();
    } catch (error) {
      retry = { text, id };
      pending.remove();
      if (!$("text").value) $("text").value = text;
      fit();
      onError(`Не надіслано: ${error.message}. Текст лишився в полі, спробуйте ще раз.`);
    } finally {
      sending = false;
      $("send").disabled = $("attach").disabled = $("camera").disabled = false;
      toEnd();
    }
  }

  function fit() {
    $("text").style.height = "auto";
    $("text").style.height = `${Math.min($("text").scrollHeight, 140)}px`;
  }

  $("composer").onsubmit = send;
  $("text").oninput = fit;
  $("text").onkeydown = e => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(pointer: fine)").matches) { e.preventDefault(); $("composer").requestSubmit(); }
  };
  $("attach").onclick = () => $("photoInput").click();
  $("camera").onclick = () => $("cameraInput").click();
  $("photoInput").onchange = $("cameraInput").onchange = async ({ target }) => {
    try {
      const added = await Promise.all([...target.files].slice(0, MAX_PHOTOS - photos.length).map(shrink));
      photos.push(...added);
      retry = null;
      drawPhotos();
    } catch (error) {
      onError(`Фото не додано: ${error.message}`);
    } finally {
      target.value = "";
    }
  };

  return { load, toEnd, clear: () => $("log").replaceChildren() };
}

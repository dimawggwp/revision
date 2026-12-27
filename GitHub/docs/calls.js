// SDP is exchanged through the authenticated room. Audio and video go over WebRTC.
let activeCall = null;
function releaseCall(session) {
  if (activeCall === session) activeCall = null;
  clearTimeout(session.timer);
  session.pc?.close();
  session.media?.getTracks().forEach((track) => track.stop());
  session.remote?.getTracks().forEach((track) => track.stop());
}
function leaveCall(send = true) {
  const c = activeCall;
  if (!c) return;
  releaseCall(c);
  if (send && me)
    api("/study/room/" + c.room, { action: "hang", token: c.token }).catch(
      () => {},
    );
}
async function signalCall(c, action, sdp) {
  const data = await api("/study/room/" + c.room, {
    action,
    token: c.token,
    video: c.video,
    sdp,
  });
  if (c !== activeCall && (action === "dial" || action === "pickup")) {
    api("/study/room/" + c.room, { action: "hang", token: c.token }).catch(
      () => {},
    );
    return;
  }
  if (room?.id === c.room && data.rev > room.rev) {
    room = data;
    paintRoom();
  }
}
async function endCall(message) {
  const c = activeCall;
  if (!c) return;
  releaseCall(c);
  if (room?.call?.token === c.token) room.call = null;
  syncCall();
  if (message) notice(message);
  try {
    await signalCall(c, "hang");
  } catch {}
}
async function gather(c, description) {
  const pc = c.pc;
  await pc.setLocalDescription(description);
  if (pc.iceGatheringState !== "complete")
    await new Promise((resolve) => {
      function done() {
        clearTimeout(timeout);
        pc.removeEventListener("icegatheringstatechange", check);
        resolve();
      }
      function check() {
        if (pc.iceGatheringState === "complete") done();
      }
      const timeout = setTimeout(done, 5500);
      pc.addEventListener("icegatheringstatechange", check);
      check();
    });
  if (!pc.localDescription.sdp.includes("a=candidate:"))
    throw new Error("No available ICE route");
  return pc.localDescription.sdp;
}
function callError() {
  return t(
    "Соединение прервалось. Попробуйте подключиться через другую сеть.|Қосылым үзілді. Басқа желіні қолданыңыз.|Connection failed. Try a different network.",
  );
}
async function startCall(video, incoming) {
  if (activeCall || room.status !== "active") return;
  if (!window.RTCPeerConnection || !navigator.mediaDevices?.getUserMedia)
    return notice(
      t(
        "Откройте сайт по HTTPS и разрешите микрофон.|HTTPS және микрофон қажет.|Use HTTPS and allow microphone access.",
      ),
    );
  const c = (activeCall = {
    token:
      incoming?.token || crypto.randomUUID().replaceAll("-", "").slice(0, 24),
    room: room.id,
    video,
    caller: !incoming,
    remote: new MediaStream(),
    phase: "setup",
  });
  c.timer = setTimeout(() => {
    if (activeCall === c)
      endCall(
        t("Время ожидания истекло.|Күту уақыты аяқталды.|Call timed out."),
      );
  }, 90000);
  syncCall();
  try {
    c.media = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: video
        ? { width: { ideal: 640 }, height: { ideal: 360 }, facingMode: "user" }
        : false,
    });
    if (activeCall !== c) return releaseCall(c);
    const config = await api("/study/ice/" + c.room);
    if (activeCall !== c) return;
    const pc = (c.pc = new RTCPeerConnection(config));
    for (const track of c.media.getTracks()) {
      pc.addTrack(track, c.media);
      track.onended = () => {
        if (activeCall === c) endCall();
      };
    }
    pc.ontrack = (e) => {
      if (activeCall !== c) return;
      c.remote.addTrack(e.track);
      playCallStreams(c);
    };
    pc.onconnectionstatechange = () => {
      if (activeCall !== c) return;
      if (pc.connectionState === "connected") {
        clearTimeout(c.timer);
        c.phase = "connected";
        syncCall();
        if (c.caller)
          signalCall(c, "linked").catch(() => {
            if (activeCall === c) endCall(callError());
          });
      }
      if (pc.connectionState === "disconnected")
        setTimeout(() => {
          if (activeCall === c && pc.connectionState === "disconnected")
            endCall(callError());
        }, 12000);
      if (pc.connectionState === "failed" || pc.connectionState === "closed")
        endCall(callError());
    };
    if (incoming)
      await pc.setRemoteDescription({ type: "offer", sdp: incoming.offer });
    const sdp = await gather(
      c,
      incoming ? await pc.createAnswer() : await pc.createOffer(),
    );
    if (activeCall !== c) return;
    c.phase = incoming ? "connecting" : "dialing";
    await signalCall(c, incoming ? "pickup" : "dial", sdp);
    if (activeCall !== c) return;
    c.sent = true;
    syncCall();
  } catch (e) {
    if (activeCall === c)
      endCall(
        ["NotAllowedError", "NotFoundError", "NotReadableError"].includes(
          e.name,
        )
          ? t(
              "Проверьте доступ к микрофону и камере в настройках браузера.|Камера мен микрофонды тексеріңіз.|Check microphone and camera access.",
            )
          : e.status
            ? e.message
            : callError(),
      );
  }
}
function playCallStreams(c) {
  const own = document.getElementById("ownFeed"),
    peer = document.getElementById("peerFeed");
  if (!own || !peer) return;
  own.muted = true;
  if (own.srcObject !== c.media && c.media) own.srcObject = c.media;
  if (peer.srcObject !== c.remote) peer.srcObject = c.remote;
  if (c.remote.getTracks().length && peer.paused)
    peer.play().catch(() => {
      const unlock = document.getElementById("playCall");
      if (unlock) unlock.hidden = false;
    });
}
function syncCall() {
  const dock = document.getElementById("callDock");
  if (!dock || !room) return;
  const c = activeCall;
  const track = (kind) => c?.media?.getTracks().find((v) => v.kind === kind);
  const data = room.call;
  const ring = data?.until > fileTime() ? data : null;
  const button = (key, label, cls = "") =>
    `<button type="button" data-call="${key}" class="${cls}">${t(label)}</button>`;
  const hang = button("hang", "Завершить|Аяқтау|End", "redCall");
  if (c) {
    if (c.room !== room.id || (c.sent && ring?.token !== c.token)) {
      releaseCall(c);
      return syncCall();
    }
    if (
      c.caller &&
      ring?.token === c.token &&
      ring?.answer &&
      !c.accepted &&
      c.pc
    ) {
      c.accepted = true;
      c.phase = "connecting";
      c.pc
        .setRemoteDescription({ type: "answer", sdp: ring.answer })
        .catch(() => {
          if (c === activeCall) endCall(callError());
        });
    }
    if (!dock.querySelector("#peerFeed")) {
      dock.innerHTML = `<div class="feeds ${c.video ? "videoOn" : ""}"><video autoplay playsinline id="peerFeed"></video><video muted autoplay playsinline id="ownFeed"></video></div><button hidden id="playCall">${t("Включить звук|Дыбысты қосу|Play audio")}</button><small role="status"></small><div class="callBar"></div>`;
      dock.querySelector("#playCall").onclick = async (e) => {
        await dock.querySelector("#peerFeed").play();
        e.target.hidden = true;
      };
    }
    dock.querySelector("small").textContent = t(
      {
        setup: "Подключаем устройства…|Қосылуда…|Setting up…",
        dialing: "Вызываем…|Қоңырау шалуда…|Calling…",
        connecting: "Соединяем…|Қосылуда…|Connecting…",
        connected: "В эфире|Байланыс орнатылды|Connected",
      }[c.phase],
    );
    put(
      "#callDock .callBar",
      (track("audio")
        ? button(
            "audio",
            track("audio").enabled
              ? "Выкл. микрофон|Микрофонды өшіру|Mute"
              : "Вкл. микрофон|Микрофонды қосу|Unmute",
          )
        : "") +
        (track("video")
          ? button(
              "video",
              track("video").enabled
                ? "Выкл. камеру|Камераны өшіру|Camera off"
                : "Вкл. камеру|Камераны қосу|Camera on",
            )
          : "") +
        hang,
    );
    playCallStreams(c);
  } else {
    const invite =
      ring && ring.side !== room.side && ring.offer && !ring.answer;
    const html = invite
      ? `<b>${t(ring.video ? "Входящий видеозвонок|Бейнеқоңырау|Incoming video call" : "Входящий звонок|Қоңырау|Incoming call")}</b><div class="callBar">${button("accept", "Принять|Қабылдау|Accept")}${button("decline", "Отклонить|Бас тарту|Decline", "redCall")}</div>`
      : ring
        ? `<div class="callBar">${button("decline", "Закрыть прошлый вызов|Қоңырауды жабу|Clear previous call")}</div>`
        : `<div class="callBar">${button("dial", "Аудиозвонок|Аудиоқоңырау|Audio call")}${button("camera", "Видеозвонок|Бейнеқоңырау|Video call")}</div><small>${t("Прямое соединение может раскрыть IP собеседнику. Без записи.|Серіктес IP мекенжайын көруі мүмкін. Жазба жоқ.|A direct call may reveal your IP to your partner. No recording.")}</small>`;
    if (dock.dataset.cached !== html || dock.querySelector(".feeds")) {
      dock.innerHTML = html;
      dock.dataset.cached = html;
    }
  }
  dock.onclick = (e) => {
    const key = e.target.closest("[data-call]")?.dataset.call;
    if (key === "dial" || key === "camera") startCall(key === "camera");
    if (key === "accept" && ring) startCall(ring.video, ring);
    if (key === "decline" && ring)
      updateRoom({ action: "hang", token: ring.token }).catch((e) =>
        notice(e.message),
      );
    if (key === "hang") endCall();
    if (key === "audio" || key === "video") {
      const tr = track(key);
      if (tr) tr.enabled = !tr.enabled;
      syncCall();
    }
  };
}
window.addEventListener("pagehide", () => leaveCall());

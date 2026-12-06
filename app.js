// The Family Room — standalone room page logic (v1: Alex, Shell, Darque Jr).
//
// Flow: enter a name -> ask the token service for a short-lived LiveKit
// token -> connect to the LiveKit Cloud project -> publish camera + mic ->
// render every participant's video in the grid. The API secret never touches
// this page; it only ever holds a per-join token that expires in hours.

(function () {
  "use strict";

  var config = window.FAMILY_ROOM_CONFIG || {};
  var LK = window.LivekitClient;

  var els = {
    joinCard: document.getElementById("join-card"),
    nameInput: document.getElementById("name-input"),
    joinBtn: document.getElementById("join-btn"),
    callArea: document.getElementById("call-area"),
    grid: document.getElementById("grid"),
    controls: document.getElementById("controls"),
    micBtn: document.getElementById("mic-btn"),
    camBtn: document.getElementById("cam-btn"),
    pipBtn: document.getElementById("pip-btn"),
    leaveBtn: document.getElementById("leave-btn"),
    soundBtn: document.getElementById("sound-btn"),
    status: document.getElementById("status"),
    error: document.getElementById("error"),
    knockEnableBtn: document.getElementById("knock-enable-btn"),
    knockBtn: document.getElementById("knock-btn"),
    knockState: document.getElementById("knock-state"),
  };

  var room = null;
  var tiles = {}; // identity -> { tile, videoEl, labelEl }

  // Remember the last-used name on this phone (convenience only).
  try {
    var saved = localStorage.getItem("family-room-name");
    if (saved) els.nameInput.value = saved;
  } catch (e) { /* private mode etc. — ignore */ }

  function setStatus(text) {
    els.status.textContent = text;
  }

  function showError(text) {
    if (!text) {
      els.error.style.display = "none";
      els.error.textContent = "";
      return;
    }
    els.error.textContent = text;
    els.error.style.display = "block";
  }

  function initials(name) {
    var parts = (name || "?").trim().split(/\s+/);
    var out = parts[0].charAt(0);
    if (parts.length > 1) out += parts[parts.length - 1].charAt(0);
    return out.toUpperCase();
  }

  function getOrCreateTile(participant) {
    var identity = participant.identity;
    if (tiles[identity]) return tiles[identity];

    var tile = document.createElement("div");
    tile.className = "tile no-video";
    tile.dataset.identity = identity;

    var fallback = document.createElement("div");
    fallback.className = "avatar-fallback";
    fallback.textContent = initials(participant.name || identity);
    tile.appendChild(fallback);

    var label = document.createElement("div");
    label.className = "label";
    var nameSpan = document.createElement("span");
    nameSpan.textContent = participant.name || identity;
    var micOff = document.createElement("span");
    micOff.className = "mic-off";
    micOff.textContent = "muted";
    label.appendChild(nameSpan);
    label.appendChild(micOff);
    tile.appendChild(label);

    els.grid.appendChild(tile);
    var entry = { tile: tile, videoEl: null };
    tiles[identity] = entry;
    refreshTileState(participant);
    return entry;
  }

  function removeTile(identity) {
    var entry = tiles[identity];
    if (!entry) return;
    if (entry.tile.parentNode) entry.tile.parentNode.removeChild(entry.tile);
    delete tiles[identity];
  }

  function refreshTileState(participant) {
    var entry = tiles[participant.identity];
    if (!entry) return;
    entry.tile.classList.toggle("muted", !participant.isMicrophoneEnabled);
  }

  function attachTrack(participant, track) {
    if (track.kind === LK.Track.Kind.Video) {
      var entry = getOrCreateTile(participant);
      var el = track.attach();
      el.autoplay = true;
      el.playsInline = true;
      el.disablePictureInPicture = false; // PiP must stay allowed
      if (participant.isLocal) el.muted = true;
      // Replace any previous video element in this tile.
      var old = entry.tile.querySelector("video");
      if (old) old.remove();
      entry.tile.insertBefore(el, entry.tile.firstChild);
      entry.videoEl = el;
      entry.tile.classList.remove("no-video");
    } else if (track.kind === LK.Track.Kind.Audio && !participant.isLocal) {
      var audioEl = track.attach();
      audioEl.autoplay = true;
      document.body.appendChild(audioEl);
    }
  }

  function detachTrack(participant, track) {
    track.detach().forEach(function (el) {
      el.remove();
    });
    if (track.kind === LK.Track.Kind.Video) {
      var entry = tiles[participant.identity];
      if (entry) {
        entry.videoEl = null;
        entry.tile.classList.add("no-video");
      }
    }
  }

  function wireRoomEvents(r) {
    r.on(LK.RoomEvent.TrackSubscribed, function (track, _pub, participant) {
      attachTrack(participant, track);
    });
    r.on(LK.RoomEvent.TrackUnsubscribed, function (track, _pub, participant) {
      detachTrack(participant, track);
    });
    r.on(LK.RoomEvent.LocalTrackPublished, function (pub, participant) {
      if (pub.track) attachTrack(participant, pub.track);
    });
    r.on(LK.RoomEvent.LocalTrackUnpublished, function (pub, participant) {
      if (pub.track) detachTrack(participant, pub.track);
    });
    r.on(LK.RoomEvent.TrackMuted, function (_pub, participant) {
      refreshTileState(participant);
    });
    r.on(LK.RoomEvent.TrackUnmuted, function (_pub, participant) {
      refreshTileState(participant);
    });
    r.on(LK.RoomEvent.ParticipantConnected, function (participant) {
      getOrCreateTile(participant);
      setStatus(participant.name + " is here.");
    });
    r.on(LK.RoomEvent.ParticipantDisconnected, function (participant) {
      removeTile(participant.identity);
      setStatus(participant.name + " left.");
    });
    r.on(LK.RoomEvent.Reconnecting, function () {
      setStatus("Connection wobbled — reconnecting…");
    });
    r.on(LK.RoomEvent.Reconnected, function () {
      setStatus("Back in the room.");
    });
    r.on(LK.RoomEvent.AudioPlaybackStatusChanged, function () {
      els.soundBtn.style.display = r.canPlaybackAudio ? "none" : "block";
    });
    r.on(LK.RoomEvent.Disconnected, function () {
      leaveUI();
      setStatus("You left the room.");
    });
  }

  function fetchToken(name) {
    if (!config.tokenEndpoint) {
      return Promise.reject(
        new Error("The room is not set up yet (no token service address).")
      );
    }
    var headers = { "Content-Type": "application/json" };
    if (config.gate) headers["x-family-gate"] = config.gate;
    return fetch(config.tokenEndpoint, {
      method: "POST",
      headers: headers,
      body: JSON.stringify({ name: name }),
    }).then(function (res) {
      return res.json().then(function (data) {
        if (!res.ok) {
          throw new Error(data.error || "The token service said no (" + res.status + ").");
        }
        if (!data.token || !data.url) {
          throw new Error("The token service sent an incomplete answer.");
        }
        return data;
      });
    });
  }

  function join() {
    var name = els.nameInput.value.trim();
    if (!name) {
      showError("Type your name first, then join.");
      els.nameInput.focus();
      return;
    }
    if (!LK) {
      showError("The LiveKit library failed to load — check your connection and try again.");
      return;
    }
    showError("");
    els.joinBtn.disabled = true;
    els.joinBtn.textContent = "Joining…";
    setStatus("Getting your key to the room…");

    fetchToken(name)
      .then(function (data) {
        try {
          localStorage.setItem("family-room-name", name);
        } catch (e) { /* ignore */ }

        room = new LK.Room({ adaptiveStream: true, dynacast: true });
        wireRoomEvents(room);
        return room.connect(data.url, data.token).then(function () {
          return room.localParticipant
            .enableCameraAndMicrophone()
            .catch(function (err) {
              showError(
                "You're in, but camera/mic didn't start: " + err.message +
                " — check the browser's camera permission, then use the Mic/Camera buttons."
              );
            });
        });
      })
      .then(function () {
        if (!room) return;
        getOrCreateTile(room.localParticipant);
        room.remoteParticipants.forEach(function (p) {
          getOrCreateTile(p);
          p.trackPublications.forEach(function (pub) {
            if (pub.track) attachTrack(p, pub.track);
          });
        });
        els.joinCard.style.display = "none";
        els.callArea.style.display = "flex";
        els.controls.style.display = "flex";
        updateControlStates();
        if (room.canPlaybackAudio === false) {
          els.soundBtn.style.display = "block";
        }
        var count = room.remoteParticipants.size;
        setStatus(
          count === 0
            ? "You're in. Waiting for family to knock…"
            : "You're in — " + count + " other" + (count === 1 ? "" : "s") + " here."
        );
        els.joinBtn.disabled = false;
        els.joinBtn.textContent = "Join the Family Room";
        // Doorbell: let the family's phones know someone came in
        // (fire-and-forget, throttled inside sendKnock).
        sendKnock(true);
      })
      .catch(function (err) {
        if (room) {
          room.disconnect();
          room = null;
        }
        els.joinBtn.disabled = false;
        els.joinBtn.textContent = "Join the Family Room";
        setStatus("Not connected.");
        showError("Couldn't join: " + err.message);
      });
  }

  // ------------------------------------------------------------------
  // Picture-in-Picture: pop the family's video out into a small
  // floating window so it stays on screen when the app is left
  // mid-call (switching apps, going home, a notification, …).
  // ------------------------------------------------------------------
  function pipSupported() {
    return (
      "pictureInPictureEnabled" in document &&
      document.pictureInPictureEnabled
    );
  }

  function isPlaying(el) {
    return !!el && !el.paused && !el.ended && el.readyState >= 2;
  }

  // Prefer the first REMOTE participant's playing video (that's who
  // you want to keep seeing); fall back to any playing video element.
  function findPipVideo() {
    var fallback = null;
    var localIdentity =
      room && room.localParticipant ? room.localParticipant.identity : null;
    for (var identity in tiles) {
      var el = tiles[identity].videoEl;
      if (!isPlaying(el)) continue;
      if (identity !== localIdentity) return el;
      if (!fallback) fallback = el;
    }
    return fallback;
  }

  function popOutVideo() {
    if (!pipSupported()) {
      setStatus("Pop-out video isn't available in this browser.");
      return;
    }
    // Tapping again while popped out puts the video back.
    if (document.pictureInPictureElement) {
      document.exitPictureInPicture().catch(function () { /* ignore */ });
      return;
    }
    var el = findPipVideo();
    if (!el || typeof el.requestPictureInPicture !== "function") {
      setStatus("No video to pop out yet — wait until family is on screen.");
      return;
    }
    el.requestPictureInPicture().catch(function () {
      setStatus("Couldn't pop the video out — try again in a moment.");
    });
  }

  function exitPip() {
    if (document.pictureInPictureElement) {
      document.exitPictureInPicture().catch(function () { /* ignore */ });
    }
  }

  // Best-effort auto-pop: when the app is hidden mid-call, try to float
  // the remote video so the call stays visible. Browsers gate this
  // differently (Chrome on Android may want a user gesture first), so
  // failures are ignored silently — the Pop out button always works.
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState !== "hidden") return;
    if (!room || !pipSupported() || document.pictureInPictureElement) return;
    var el = findPipVideo();
    if (el && typeof el.requestPictureInPicture === "function") {
      el.requestPictureInPicture().catch(function () { /* ignore */ });
    }
  });

  function leaveUI() {
    exitPip();
    tiles = {};
    els.grid.innerHTML = "";
    els.callArea.style.display = "none";
    els.controls.style.display = "none";
    els.soundBtn.style.display = "none";
    els.joinCard.style.display = "block";
  }

  function leave() {
    if (room) {
      var r = room;
      room = null;
      r.disconnect();
    }
    leaveUI();
    setStatus("You left the room.");
  }

  function updateControlStates() {
    if (!room) return;
    var lp = room.localParticipant;
    els.micBtn.classList.toggle("off", !lp.isMicrophoneEnabled);
    els.camBtn.classList.toggle("off", !lp.isCameraEnabled);
    refreshTileState(lp);
  }

  // ------------------------------------------------------------------
  // Doorbell (Step 3): Web Push knocks.
  //
  // "Enable knocks on this phone" asks for the notification permission,
  // creates this phone's push subscription, and stores it (with the
  // typed name) via the subscribe endpoint. From then on, the knock
  // endpoint can ring this phone even with the app closed: joining the
  // room knocks automatically, and "Knock for family" knocks manually.
  // ------------------------------------------------------------------
  var KNOCK_THROTTLE_MS = 10 * 60 * 1000; // auto-knocks: at most one per 10 min
  var lastKnockKey = "family-room-last-knock";

  function urlBase64ToUint8Array(base64String) {
    var padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    var base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    var raw = window.atob(base64);
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function pushSupported() {
    return (
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window
    );
  }

  function setKnockState(text) {
    els.knockState.textContent = text;
  }

  function refreshKnockUI() {
    if (!pushSupported()) {
      els.knockEnableBtn.disabled = true;
      els.knockEnableBtn.textContent = "Knocks aren't available in this browser";
      setKnockState("Open this page in Chrome to turn knocks on.");
      return;
    }
    if (Notification.permission === "denied") {
      setKnockState(
        "Notifications are blocked for this site — allow them in the browser settings to get knocks."
      );
      return;
    }
    navigator.serviceWorker.ready
      .then(function (reg) {
        return reg.pushManager.getSubscription();
      })
      .then(function (sub) {
        if (sub && Notification.permission === "granted") {
          els.knockEnableBtn.textContent = "Knocks are on for this phone";
          setKnockState(
            "You're set — knocks will ring this phone even with the app closed."
          );
        }
      })
      .catch(function () {
        /* leave the defaults */
      });
  }

  function enableKnocks() {
    var name = els.nameInput.value.trim();
    if (!name) {
      showError("Type your name first — knocks need to know who this phone belongs to.");
      els.nameInput.focus();
      return;
    }
    if (!pushSupported()) {
      showError("This browser can't take knocks — try Chrome on this phone.");
      return;
    }
    if (!config.subscribeEndpoint || !config.vapidPublicKey) {
      showError("The doorbell isn't set up yet.");
      return;
    }
    showError("");
    els.knockEnableBtn.disabled = true;
    var wantedKey = urlBase64ToUint8Array(config.vapidPublicKey);

    Notification.requestPermission()
      .then(function (permission) {
        if (permission !== "granted") {
          throw new Error(
            "Notifications weren't allowed — no knocks can reach this phone until they are."
          );
        }
        return navigator.serviceWorker.ready;
      })
      .then(function (reg) {
        return reg.pushManager.getSubscription().then(function (existing) {
          if (!existing) return null;
          var current =
            existing.options && existing.options.applicationServerKey
              ? new Uint8Array(existing.options.applicationServerKey)
              : null;
          var same =
            current &&
            current.length === wantedKey.length &&
            current.every(function (b, i) {
              return b === wantedKey[i];
            });
          if (same) return existing;
          // Subscribed under a different key — start over.
          return existing.unsubscribe().then(function () {
            return null;
          });
        }).then(function (sub) {
          if (sub) return sub;
          return reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: wantedKey,
          });
        });
      })
      .then(function (sub) {
        var headers = { "Content-Type": "application/json" };
        if (config.gate) headers["x-family-gate"] = config.gate;
        return fetch(config.subscribeEndpoint, {
          method: "POST",
          headers: headers,
          body: JSON.stringify({ name: name, subscription: sub.toJSON() }),
        }).then(function (res) {
          return res
            .json()
            .catch(function () {
              return {};
            })
            .then(function (data) {
              if (!res.ok) {
                throw new Error(
                  data.error || "The doorbell service said no (" + res.status + ")."
                );
              }
            });
        });
      })
      .then(function () {
        try {
          localStorage.setItem("family-room-name", name);
        } catch (e) { /* ignore */ }
        els.knockEnableBtn.disabled = false;
        els.knockEnableBtn.textContent = "Knocks are on for this phone";
        setKnockState(
          "You're set — knocks will ring this phone even with the app closed."
        );
        setStatus("Knocks are on for this phone.");
      })
      .catch(function (err) {
        els.knockEnableBtn.disabled = false;
        showError("Couldn't turn knocks on: " + err.message);
      });
  }

  // Fire a knock as `name`. Auto-knocks (from joining) are throttled so
  // re-joins within ~10 minutes don't ring everyone again; a manual
  // knock always goes but also restarts the throttle window, so joining
  // right after a manual knock doesn't double-ring.
  function sendKnock(auto) {
    var name = els.nameInput.value.trim();
    if (!name || !config.knockEndpoint) return Promise.resolve(false);
    try {
      var last = parseInt(localStorage.getItem(lastKnockKey) || "0", 10);
      if (auto && Date.now() - last < KNOCK_THROTTLE_MS) {
        return Promise.resolve(false);
      }
      localStorage.setItem(lastKnockKey, String(Date.now()));
    } catch (e) {
      /* private mode etc. — knock anyway */
    }
    var headers = { "Content-Type": "application/json" };
    if (config.gate) headers["x-family-gate"] = config.gate;
    return fetch(config.knockEndpoint, {
      method: "POST",
      headers: headers,
      body: JSON.stringify({ from: name }),
      keepalive: true,
    })
      .then(function (res) {
        return res.ok;
      })
      .catch(function () {
        return false;
      });
  }

  function manualKnock() {
    var name = els.nameInput.value.trim();
    if (!name) {
      showError("Type your name first, then knock.");
      els.nameInput.focus();
      return;
    }
    showError("");
    els.knockBtn.disabled = true;
    setStatus("Knocking — ringing the family's phones…");
    sendKnock(false).then(function (ok) {
      els.knockBtn.disabled = false;
      if (ok) {
        setStatus("Knock sent — their phones should be ringing now.");
      } else {
        showError("The knock didn't go through — check your connection and try again.");
      }
    });
  }

  els.knockEnableBtn.addEventListener("click", enableKnocks);
  els.knockBtn.addEventListener("click", manualKnock);
  refreshKnockUI();

  els.joinBtn.addEventListener("click", join);
  els.nameInput.addEventListener("keydown", function (ev) {
    if (ev.key === "Enter") join();
  });
  els.leaveBtn.addEventListener("click", leave);
  els.micBtn.addEventListener("click", function () {
    if (!room) return;
    var lp = room.localParticipant;
    lp.setMicrophoneEnabled(!lp.isMicrophoneEnabled)
      .then(updateControlStates)
      .catch(function (err) { showError("Mic toggle failed: " + err.message); });
  });
  els.camBtn.addEventListener("click", function () {
    if (!room) return;
    var lp = room.localParticipant;
    lp.setCameraEnabled(!lp.isCameraEnabled)
      .then(updateControlStates)
      .catch(function (err) { showError("Camera toggle failed: " + err.message); });
  });
  els.soundBtn.addEventListener("click", function () {
    if (room) room.startAudio();
  });
  els.pipBtn.addEventListener("click", popOutVideo);
  window.addEventListener("beforeunload", function () {
    if (room) room.disconnect();
  });
})();

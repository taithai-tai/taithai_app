    import {
      loginWithGoogle,
      logout,
      subscribeAuth,
      getMyPublicProfile,
      enableMyMovieProfile,
      searchPublicProfiles,
      getPublicProfile,
      getMyMovieCollection,
      subscribeMyMovieCollection,
      saveMyMovieCollection
    } from "../firebase-auth.js?v=20260731-1";

    const loginBtn = document.getElementById("googleLoginBtn");
    const logoutBtn = document.getElementById("logoutBtn");
    const userProfileBar = document.getElementById("userProfileBar");
    const userAvatar = document.getElementById("userAvatar");
    const userName = document.getElementById("userName");
    const userEmail = document.getElementById("userEmail");
    const peopleSearchWrap = document.getElementById("peopleSearchWrap");
    const peopleSearchInput = document.getElementById("peopleSearchInput");
    const peopleSearchResults = document.getElementById("peopleSearchResults");
    const profileModal = document.getElementById("profileModal");
    const profileSetup = document.getElementById("profileSetup");
    const publicProfileView = document.getElementById("publicProfileView");
    const authFeedback = window.MovieMemoryAuthFeedback;
    let signedInUser = null;
    let myProfile = null;
    let peopleSearchTimer = null;
    let movieSyncTimer = null;
    let movieCollectionUnsubscribe = null;
    let collection = [];
    // Goes up with every change made here, so a slow save cannot undo a newer one.
    let collectionVersion = 0;
    // The account whose movies have been read. Nothing is sent before that.
    let loadedUid = null;
    let isSending = false;
    let syncWarningShown = false;
    const profileSearchCache = new Map();
    const usernameCacheKey = uid => `movie_memory_username_${uid}`;
    const movieSyncKey = uid => `movie_memory_public_sync_v3_${uid}`;
    const accountMoviesKey = uid => `movie_memory_collection_${uid}`;
    const pendingSyncKey = uid => `movie_memory_pending_sync_${uid}`;
    const legacyOwnerKey = "movie_memory_legacy_owner_uid";
    const collectionKey = "taithai_movie_memory_v2";
    const changedKey = "movie_memory_local_dirty";
    const deletedKey = "movie_memory_deleted";
    const ACCOUNT_LIMIT = 300;
    const RETRY_MS = 15000;

    function readStoredCollection(key) {
      try {
        const value = JSON.parse(localStorage.getItem(key) || "[]");
        return Array.isArray(value) ? value : [];
      } catch {
        return [];
      }
    }

    function currentLocalCollection() {
      return readStoredCollection(collectionKey);
    }

    function imageFingerprint(value) {
      const image = String(value || "");
      if (/^https:\/\//.test(image)) return image;
      if (/^data:image\//.test(image)) return `local-image:${image.length}:${image.slice(-48)}`;
      return "";
    }

    function publicMovieFingerprint(collection) {
      return JSON.stringify((Array.isArray(collection) ? collection : []).map(movie => ({
        id: movie.id,
        title: movie.title,
        tmdbId: movie.tmdbId,
        watchDate: movie.watchDate,
        releaseDate: movie.releaseDate,
        format: movie.format,
        cinema: movie.cinema,
        seat: movie.seat,
        companion: movie.companion,
        rating: movie.rating,
        note: movie.note,
        posterImg: /^https:\/\//.test(movie.posterImg || "") ? movie.posterImg : "",
        ticketImg: imageFingerprint(movie.ticketImg),
        viewings: (Array.isArray(movie.viewings) ? movie.viewings : []).map(viewing => ({
          id: viewing.id,
          watchDate: viewing.watchDate,
          format: viewing.format,
          cinema: viewing.cinema,
          seat: viewing.seat,
          companion: viewing.companion,
          memory: viewing.memory,
          ticketImg: imageFingerprint(viewing.ticketImg),
          createdAt: viewing.createdAt
        })),
        updatedAt: movie.updatedAt
      })));
    }

    function mergeCloudWithLocal(cloudMovies, localMovies) {
      const localById = new Map((Array.isArray(localMovies) ? localMovies : []).map(movie => [movie.id, movie]));
      return (Array.isArray(cloudMovies) ? cloudMovies : []).map(movie => {
        const local = localById.get(movie.id);
        if (!local) return movie;
        const localViewings = new Map((Array.isArray(local.viewings) ? local.viewings : []).map(viewing => [viewing.id, viewing]));
        return {
          ...movie,
          posterImg: movie.posterImg || (/^data:image\//.test(local.posterImg || "") ? local.posterImg : ""),
          ticketImg: movie.ticketImg || (/^data:image\//.test(local.ticketImg || "") ? local.ticketImg : ""),
          viewings: Array.isArray(movie.viewings) && movie.viewings.length
            ? movie.viewings.map(viewing => {
                const localViewing = localViewings.get(viewing.id);
                return {
                  ...viewing,
                  ticketImg: viewing.ticketImg || (/^data:image\//.test(localViewing?.ticketImg || "") ? localViewing.ticketImg : "")
                };
              })
            : (Array.isArray(local.viewings) ? local.viewings : [])
        };
      });
    }

    // Keeps the movies of both sides. The newer version wins where a movie is in both.
    function joinCollections(first, second) {
      const joined = new Map(mergeCloudWithLocal(first, second).map(movie => [movie.id, movie]));
      second.forEach(movie => {
        const other = joined.get(movie.id);
        if (!other || String(movie.updatedAt || "") > String(other.updatedAt || "")) joined.set(movie.id, movie);
      });
      return [...joined.values()];
    }

    function withoutDeleted(list) {
      const deleted = new Set(readStoredCollection(deletedKey));
      return list.filter(movie => !deleted.has(movie.id));
    }

    // An out-of-date copy is worse than none.
    function keepAccountCopy(uid, list) {
      try {
        localStorage.setItem(accountMoviesKey(uid), JSON.stringify(list));
        return true;
      } catch {
        localStorage.removeItem(accountMoviesKey(uid));
        localStorage.removeItem(pendingSyncKey(uid));
        return false;
      }
    }

    function remember(key, value) {
      try {
        localStorage.setItem(key, value);
      } catch {
        localStorage.removeItem(key);
      }
    }

    // app.js stores and shows the replacement.
    function showCollection(list) {
      collection = list;
      window.dispatchEvent(new CustomEvent("movie-memory:replace", { detail: list }));
    }

    const hasChanges = () => localStorage.getItem(changedKey) === "1";

    // Sends the collection to the account, again if it changes meanwhile.
    async function sendCollection() {
      if (isSending) return;
      isSending = true;
      try {
        while (signedInUser && loadedUid === signedInUser.uid) {
          const user = signedInUser;
          const sending = collection;
          const version = collectionVersion;
          if (localStorage.getItem(movieSyncKey(user.uid)) !== publicMovieFingerprint(sending)) {
            if (sending.length > ACCOUNT_LIMIT) {
              showToast(`บัญชีเก็บได้ ${ACCOUNT_LIMIT} เรื่อง การเปลี่ยนแปลงล่าสุดจึงอยู่เฉพาะในเครื่องนี้`);
              return;
            }
            const saved = await saveMyMovieCollection(user, sending);
            if (signedInUser?.uid !== user.uid) continue;
            if (collectionVersion !== version) continue;
            const synced = mergeCloudWithLocal(saved.movies, sending);
            keepAccountCopy(user.uid, synced);
            remember(movieSyncKey(user.uid), publicMovieFingerprint(synced));
            showCollection(synced);
          }
          [pendingSyncKey(user.uid), changedKey, deletedKey].forEach(key => localStorage.removeItem(key));
          syncWarningShown = false;
          return;
        }
      } catch (error) {
        console.warn("Movie sync failed:", error);
        if (!syncWarningShown) {
          syncWarningShown = true;
          showToast(error?.message === "TICKET_UPLOAD_FAILED"
            ? "บันทึกหนังแล้ว แต่รูปตั๋วยังรอซิงก์กับบัญชี"
            : "บันทึกในเครื่องแล้ว แต่ซิงก์โปรไฟล์ไม่สำเร็จ");
        }
        scheduleSend(RETRY_MS);
      } finally {
        isSending = false;
      }
    }

    function scheduleSend(delay) {
      clearTimeout(movieSyncTimer);
      movieSyncTimer = setTimeout(sendCollection, delay);
    }

    // Movies left here by another account go back to that account's copy.
    function setAsideOtherAccount(uid) {
      const owner = localStorage.getItem(legacyOwnerKey);
      if (!owner || owner === uid) return;
      if (hasChanges()) {
        const theirs = withoutDeleted(joinCollections(readStoredCollection(accountMoviesKey(owner)), collection));
        // Without room for both, the copy takes the place of what is shown.
        if (!keepAccountCopy(owner, theirs)) {
          localStorage.setItem(collectionKey, "[]");
          keepAccountCopy(owner, theirs);
        }
        remember(pendingSyncKey(owner), "1");
      }
      [legacyOwnerKey, changedKey, deletedKey].forEach(key => localStorage.removeItem(key));
      showCollection([]);
    }

    async function joinAccount(user) {
      const isCurrent = () => signedInUser?.uid === user.uid;
      let cloud;
      while (!cloud) {
        try {
          cloud = await getMyMovieCollection(user);
        } catch (error) {
          // Changes stay in this browser until the account can be read.
          console.warn("Movie collection load failed:", error);
          await new Promise(resolve => setTimeout(resolve, RETRY_MS));
        }
        if (!isCurrent() || loadedUid === user.uid) return;
      }
      const copy = readStoredCollection(accountMoviesKey(user.uid));
      const unsent = localStorage.getItem(pendingSyncKey(user.uid)) !== null;
      let joined;
      if (cloud.exists) joined = mergeCloudWithLocal(cloud.movies, copy);
      else joined = copy.length || unsent || hasChanges() ? copy : collection;
      if (unsent) joined = joinCollections(joined, copy);
      if (hasChanges()) joined = joinCollections(joined, collection);
      joined = withoutDeleted(joined);

      remember(legacyOwnerKey, user.uid);
      loadedUid = user.uid;
      keepAccountCopy(user.uid, joined);
      showCollection(joined);
      sendCollection();
      movieCollectionUnsubscribe = subscribeMyMovieCollection(user, remoteMovies => {
        if (!isCurrent() || isSending || hasChanges() || localStorage.getItem(pendingSyncKey(user.uid)) !== null) return;
        const latest = mergeCloudWithLocal(remoteMovies, collection);
        keepAccountCopy(user.uid, latest);
        remember(movieSyncKey(user.uid), publicMovieFingerprint(remoteMovies));
        showCollection(latest);
      });
    }

    async function openUsernameSetup() {
      const target = signedInUser;
      if (!target) return;
      const fileMode = window.location.protocol === "file:";
      if (!fileMode && !window.location.pathname.replace(/\/+$/, "").endsWith("/Movie-Memory/account")) {
        window.location.href = "/Movie-Memory/account/";
        return;
      }
      let profile;
      try {
        profile = await getMyPublicProfile(target);
      } catch {
        if (signedInUser?.uid === target.uid) showToast("โหลดไอดีไม่สำเร็จ กรุณาลองอีกครั้ง");
        return;
      }
      if (signedInUser?.uid !== target.uid || !profile?.username) return;
      myProfile = profile;
      if (profile.publicProfileEnabled) {
        await openPublicProfile(profile);
        return;
      }
      document.body.classList.add("route-page");
      document.getElementById("profileModalTitle").textContent = "เปิดโปรไฟล์ Movie Memory";
      profileSetup.hidden = false;
      publicProfileView.hidden = true;
      document.getElementById("usernameInput").value = myProfile?.username || "";
      const backButton = document.getElementById("closeProfileBtn");
      backButton.textContent = "←";
      backButton.title = "กลับ";
      if (!profileModal.open) profileModal.show();
    }

    function renderPublicMovies(publicMovies) {
      const list = Array.isArray(publicMovies) ? publicMovies : [];
      document.getElementById("socialMovies").innerHTML = list.length ? list.map(movie => `
        <article class="social-movie">
          ${movie.posterImg
            ? `<img src="${escapeHtml(movie.posterImg)}" alt="${escapeHtml(movie.title)}" loading="lazy" decoding="async">`
            : '<div class="social-movie-placeholder">🎬</div>'}
          <div class="social-movie-info">
            <strong>${escapeHtml(movie.title || "ไม่มีชื่อหนัง")}</strong>
            <small>${formatDate(movie.watchDate)} · ดู ${Math.max(1, Number(movie.watchCount) || (Array.isArray(movie.viewings) ? movie.viewings.length : 0))} ครั้ง · ${formatStars(movie.rating)}</small>
            ${movie.note ? `<p class="social-movie-review">“${escapeHtml(movie.note)}”</p>` : ''}
          </div>
        </article>
      `).join("") : `
        <div class="social-profile-empty">
          <span>🎞️</span>
          <strong>ยังไม่มีรายการหนังที่แชร์</strong>
          <small>เมื่อเจ้าของบัญชีเปิดแอป รายการหนังจะซิงก์มาแสดงที่นี่</small>
        </div>`;
    }

    async function openPublicProfile(profile) {
      if (!profile?.uid) {
        showToast("เปิดโปรไฟล์นี้ไม่สำเร็จ");
        return;
      }
      const username = profile.username || profile.uid;
      const params = new URLSearchParams({ uid: profile.uid });
      window.location.href = window.location.protocol === "file:"
        ? `./profile.html?username=${encodeURIComponent(username)}&${params.toString()}`
        : `/Movie-Memory/profile/?username=${encodeURIComponent(username)}&${params.toString()}`;
    }

    document.getElementById("closeProfileBtn").addEventListener("click", () => {
      if (window.location.protocol === "file:") {
        profileModal.close();
        document.body.classList.remove("route-page");
      } else if (window.location.pathname.includes("/Movie-Memory/account")) {
        window.location.href = "/Movie-Memory/";
      } else {
        profileModal.close();
      }
    });
    userProfileBar.addEventListener("click", event => {
      if (event.target.closest("#logoutBtn")) return;
      if (myProfile?.publicProfileEnabled) {
        openPublicProfile({
          ...myProfile,
          uid: myProfile.uid || signedInUser.uid,
          displayName: signedInUser.displayName,
          photoURL: signedInUser.photoURL,
          publicMovies: movies
        });
      } else {
        openUsernameSetup();
      }
    });
    userProfileBar.style.cursor = "pointer";

    document.getElementById("saveUsernameBtn").addEventListener("click", async () => {
      const button = document.getElementById("saveUsernameBtn");
      try {
        button.disabled = true;
        const target = signedInUser;
        const username = await enableMyMovieProfile(target);
        if (!target || signedInUser?.uid !== target.uid) return;
        myProfile = { ...(myProfile || {}), username, publicProfileEnabled: true };
        localStorage.setItem(usernameCacheKey(signedInUser.uid), username);
        userEmail.textContent = `@${username}`;
        profileModal.close();
        showToast("เปิดโปรไฟล์ Movie Memory แล้ว");
      } catch {
        showToast("เปิดโปรไฟล์ไม่สำเร็จ กรุณาลองอีกครั้ง");
      } finally {
        button.disabled = false;
      }
    });

    peopleSearchInput.addEventListener("input", () => {
      clearTimeout(peopleSearchTimer);
      peopleSearchTimer = setTimeout(async () => {
        const term = peopleSearchInput.value.trim();
        if (!term) {
          peopleSearchResults.hidden = true;
          return;
        }
        try {
          const profiles = await searchPublicProfiles(term);
          profileSearchCache.clear();
          profiles.forEach(profile => profileSearchCache.set(profile.uid, profile));
          peopleSearchResults.innerHTML = profiles.length ? profiles.map(profile => `
            <button class="people-result" type="button" data-profile-uid="${escapeHtml(profile.uid)}" data-profile-username="${escapeHtml(profile.username)}">
              <img src="${escapeHtml(profile.photoURL || `https://api.dicebear.com/7.x/bottts/svg?seed=${profile.uid}`)}" alt="" loading="lazy" decoding="async">
              <span><strong>${escapeHtml(profile.displayName || profile.username)}</strong><small>@${escapeHtml(profile.username)}</small></span>
            </button>
          `).join("") : '<div style="padding:14px;color:var(--muted)">ไม่พบบัญชีนี้</div>';
          peopleSearchResults.hidden = false;
        } catch (error) {
          console.warn("Public profile search failed:", error);
          peopleSearchResults.innerHTML = '<div style="padding:14px;color:var(--muted)">ค้นหาไม่สำเร็จ ลองใหม่อีกครั้ง</div>';
          peopleSearchResults.hidden = false;
        }
      }, 350);
    });
    peopleSearchResults.addEventListener("click", event => {
      const result = event.target.closest("[data-profile-uid]");
      if (result) openPublicProfile(profileSearchCache.get(result.dataset.profileUid));
    });
    document.addEventListener("click", event => {
      if (!peopleSearchWrap.contains(event.target)) peopleSearchResults.hidden = true;
    });

    window.addEventListener("movie-memory:changed", event => {
      // app.js goes on editing its own list, so this needs a copy.
      collection = structuredClone(Array.isArray(event.detail) ? event.detail : []);
      collectionVersion += 1;
      if (!signedInUser) return;
      remember(legacyOwnerKey, signedInUser.uid);
      // Until the account's movies are here, this may be only part of the collection.
      if (loadedUid !== signedInUser.uid) return;
      if (keepAccountCopy(signedInUser.uid, collection)) {
        remember(pendingSyncKey(signedInUser.uid), publicMovieFingerprint(collection));
      }
      scheduleSend(80);
    });
    window.addEventListener("storage", event => {
      if (event.key === collectionKey) collection = currentLocalCollection();
    });

    if (loginBtn) {
      loginBtn.addEventListener("click", async () => {
        try {
          loginBtn.style.opacity = "0.7";
          loginBtn.disabled = true;
          authFeedback?.show();
          await loginWithGoogle();
          authFeedback?.setStage("finishing");
          window.setTimeout(() => authFeedback?.hide(), 650);
        } catch (err) {
          console.error("Google Login Error:", err);
          if (err?.code === "auth/popup-closed-by-user" || err?.code === "auth/cancelled-popup-request") {
            authFeedback?.hide();
          } else {
            authFeedback?.error();
            const detail = err?.code ? ` (${err.code})` : '';
            showToast(`เข้าสู่ระบบไม่สำเร็จ${detail}`);
          }
        } finally {
          loginBtn.style.opacity = "1";
          loginBtn.disabled = false;
        }
      });
    }

    if (logoutBtn) {
      logoutBtn.addEventListener("click", async () => {
        try {
          await logout();
        } catch (err) {
          console.error("Logout Error:", err);
        }
      });
    }

    collection = currentLocalCollection();
    subscribeAuth(async (user) => {
      const previousUser = signedInUser;
      signedInUser = user;
      const accountChanged = previousUser?.uid !== user?.uid;
      if (accountChanged) {
        myProfile = null;
        movieCollectionUnsubscribe?.();
        movieCollectionUnsubscribe = null;
      }
      if (user) {
        if (loginBtn) loginBtn.style.display = "none";
        if (userProfileBar) userProfileBar.style.display = "inline-flex";

        const name = user.displayName || user.email || "User";
        const photo = user.photoURL || `https://api.dicebear.com/7.x/bottts/svg?seed=${user.uid}`;

        if (userAvatar) userAvatar.src = photo;
        if (userName) userName.textContent = name;
        const cachedUsername = localStorage.getItem(usernameCacheKey(user.uid));
        if (cachedUsername) {
          myProfile = { uid: user.uid, username: cachedUsername };
          if (userEmail) userEmail.textContent = `@${cachedUsername}`;
        }
        if (accountChanged) {
          loadedUid = null;
          setAsideOtherAccount(user.uid);
          joinAccount(user);
        }
        try {
          const profile = await getMyPublicProfile(user);
          if (signedInUser?.uid !== user.uid) return;
          myProfile = profile;
          if (myProfile?.username) {
            localStorage.setItem(usernameCacheKey(user.uid), myProfile.username);
            if (userEmail) userEmail.textContent = `@${myProfile.username}`;
          } else if (cachedUsername) {
            myProfile = { uid: user.uid, username: cachedUsername };
          } else {
            if (userEmail) userEmail.textContent = "โหลดไอดีไม่สำเร็จ";
          }
        } catch (error) {
          if (signedInUser?.uid !== user.uid) return;
          console.warn("Profile load failed:", error);
          if (!cachedUsername && userEmail) userEmail.textContent = "โหลดไอดีไม่สำเร็จ";
        }
      } else {
        myProfile = null;
        if (previousUser) setAsideOtherAccount(null);
        loadedUid = null;
        if (loginBtn) loginBtn.style.display = "inline-flex";
        if (userProfileBar) userProfileBar.style.display = "none";
      }
    });

    if (window.location.pathname.replace(/\/+$/, "").endsWith("/Movie-Memory/account")) {
      subscribeAuth(user => {
        if (user) openUsernameSetup();
        else window.location.href = "/Movie-Memory/";
      });
    }

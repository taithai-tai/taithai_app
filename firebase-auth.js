import { auth, openSignIn, logout, subscribeAuth, refreshOwnerAppSession } from '/assets/taithai-auth.js';
export { auth, openSignIn as loginWithGoogle, logout, subscribeAuth, refreshOwnerAppSession };
export { googleAvailable, googleLogin, openCredentialSettings, refreshAccount, callbackNotice } from '/assets/taithai-auth.js';
import { callBackend, backendOrigin } from '/assets/taithai-backend.js';
import { getBackendClient } from '/assets/taithai-auth.js';

async function own(user, name, body = {}) {
  if (!user || auth.currentUser?.uid !== user.uid) throw Error('LOGIN_REQUIRED');
  const result = await callBackend(name, body, await user.getIdToken());
  if (auth.currentUser?.uid !== user.uid) throw Error('ACCOUNT_CHANGED');
  return result;
}
export async function getMyPublicProfile(user) {
  if (!user) return null;
  await user.getAccountHandle();
  const record = await own(user, 'taithai_my_movies');
  return record && { uid: record.uid, displayName:record.displayName, username:record.username, publicProfileEnabled:record.publicProfileEnabled };
}
export async function enableMyMovieProfile(user) {
  await user.getAccountHandle();
  return own(user, 'taithai_enable_movie_profile');
}

// Older Movie Memory clients import this entry point.
export const claimUsername = enableMyMovieProfile;
export function searchPublicProfiles(searchText) {
  const prefix = String(searchText || '').trim().toLowerCase().replace(/^@/,'');
  if (!prefix) return Promise.resolve([]);
  return callBackend('taithai_movie_search', {prefix});
}
async function publicMovieProfile(body) {
  const profile = await callBackend('taithai_movie_profile',body);
  if (!profile) throw Error('PROFILE_NOT_FOUND');
  return {profile,movies:[...profile.publicMovies].sort((a,b)=>String(b.watchDate || '').localeCompare(String(a.watchDate || '')))};
}
export const getPublicProfile = uid => publicMovieProfile({profile_id:uid});
export const getPublicProfileByUsername = username => publicMovieProfile({handle:String(username || '').replace(/^@/,'').toLowerCase()});

function ticketReference(value) {
  if (typeof value !== 'string') return '';
  const prefix = backendOrigin + '/storage/v1/object/sign/movie-tickets/';
  if (value.startsWith(prefix)) {
    const path = value.slice(prefix.length).split('?',1)[0];
    return 'taithai-ticket:' + decodeURIComponent(path);
  }
  return value.startsWith('https://') || value.startsWith('taithai-ticket:') ? value : '';
}

function cloudMovieCollection(movies) {
  return (Array.isArray(movies) ? movies : []).slice(0, 300).map(movie => ({
    id: String(movie.id || crypto.randomUUID()).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80),
    title: String(movie.title || "").slice(0, 100),
    tmdbId: Number(movie.tmdbId) || null,
    watchDate: String(movie.watchDate || "").slice(0, 10),
    releaseDate: String(movie.releaseDate || "").slice(0, 10),
    format: String(movie.format || "").slice(0, 40),
    cinema: String(movie.cinema || "").slice(0, 80),
    seat: String(movie.seat || "").slice(0, 40),
    companion: String(movie.companion || "").slice(0, 80),
    rating: Math.min(5, Math.max(0, Math.round((Number(movie.rating) || 0) * 2) / 2)),
    note: String(movie.note || "").slice(0, 1000),
    posterImg: /^https:\/\//.test(movie.posterImg || "") ? movie.posterImg : "",
    ticketImg: ticketReference(movie.ticketImg),
    viewings: (Array.isArray(movie.viewings) ? movie.viewings : []).slice(-100).map((viewing, index) => ({
      id: String(viewing.id || `viewing_${index}`).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80),
      watchDate: String(viewing.watchDate || "").slice(0, 10),
      format: String(viewing.format || "").slice(0, 40),
      cinema: String(viewing.cinema || "").slice(0, 80),
      seat: String(viewing.seat || "").slice(0, 40),
      companion: String(viewing.companion || "").slice(0, 80),
      memory: String(viewing.memory || "").slice(0, 800),
      ticketImg: ticketReference(viewing.ticketImg),
      createdAt: String(viewing.createdAt || "").slice(0, 40)
    })),
    updatedAt: String(movie.updatedAt || "").slice(0, 40)
  }));
}

function safeStorageId(value, fallback) {
  return String(value || fallback).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80) || fallback;
}

async function uploadPrivateTicketImage(user, movieId, viewingId, imageData) {
  if (!/^data:image\/(?:jpeg|png|webp);base64,/i.test(imageData || "")) return imageData || "";
  const client = await getBackendClient();
  const type = imageData.slice(5, imageData.indexOf(';'));
  const data = Uint8Array.from(atob(imageData.slice(imageData.indexOf(',') + 1)), c => c.charCodeAt(0));
  const path = [user.uid, safeStorageId(movieId,'movie'),safeStorageId(viewingId,'viewing')].join('/');
  const { error } = await client.storage.from('movie-tickets').upload(path,data,{contentType:type,upsert:true});
  if (error) throw error;
  return 'taithai-ticket:' + path;
}

async function cloudMovieCollectionWithTicketImages(user, movies) {
  const source = (Array.isArray(movies) ? movies : []).slice(0, 300);
  const prepared = source.map(movie => ({
    ...movie,
    viewings: (Array.isArray(movie.viewings) ? movie.viewings : []).slice(-100).map(viewing => ({ ...viewing }))
  }));
  const jobs = [];

  prepared.forEach((movie, movieIndex) => {
    if (movie.viewings.length) {
      movie.viewings.forEach((viewing, viewingIndex) => {
        if (!/^data:image\//i.test(viewing.ticketImg || "")) return;
        jobs.push({ movieIndex, viewingIndex, image: viewing.ticketImg });
      });
    } else if (/^data:image\//i.test(movie.ticketImg || "")) {
      movie.viewings = [{
        id: `viewing_${movie.id || movieIndex}`,
        watchDate: movie.watchDate,
        format: movie.format,
        cinema: movie.cinema,
        seat: movie.seat,
        companion: movie.companion,
        memory: "",
        ticketImg: movie.ticketImg,
        createdAt: movie.updatedAt
      }];
      jobs.push({ movieIndex, viewingIndex: 0, image: movie.ticketImg });
    }
  });

  let failedImageUploads = 0;
  for (let start = 0; start < jobs.length; start += 3) {
    await Promise.all(jobs.slice(start, start + 3).map(async job => {
      const movie = prepared[job.movieIndex];
      const viewing = movie.viewings[job.viewingIndex];
      try {
        viewing.ticketImg = await uploadPrivateTicketImage(
          user,
          movie.id || `movie_${job.movieIndex}`,
          viewing.id || `viewing_${job.viewingIndex}`,
          job.image
        );
      } catch (error) {
        failedImageUploads += 1;
        console.warn("Ticket image upload failed:", error);
      }
    }));
  }

  prepared.forEach(movie => {
    const latest = [...movie.viewings]
      .sort((first, second) =>
        `${second.watchDate || ""}|${second.createdAt || ""}|${second.id || ""}`
          .localeCompare(`${first.watchDate || ""}|${first.createdAt || ""}|${first.id || ""}`)
      )[0];
    if (latest?.ticketImg) movie.ticketImg = latest.ticketImg;
  });

  return {
    movies: cloudMovieCollection(prepared),
    failedImageUploads
  };
}

async function resolveTicketUrls(movies, user) {
  const client = await getBackendClient();
  const holders = movies.flatMap(movie => [movie, ...(movie.viewings || [])]);
  const prefix = 'taithai-ticket:' + user.uid + '/';
  const paths = [...new Set(holders.filter(item=>item.ticketImg?.startsWith(prefix)).map(item=>item.ticketImg.slice('taithai-ticket:'.length)))];
  if (!paths.length) return movies;
  const {data,error} = await client.storage.from('movie-tickets').createSignedUrls(paths,3600);
  if (error) throw error;
  const links = new Map(data.filter(item=>item.signedUrl).map(item=>[item.path,item.signedUrl]));
  for (const item of holders) if (item.ticketImg?.startsWith(prefix)) {
    item.ticketImg=links.get(item.ticketImg.slice('taithai-ticket:'.length)) || item.ticketImg;
  }
  return movies;
}
export async function getMyMovieCollection(user) {
  if (!user) return {exists:false,source:'none',movies:[]};
  const data = await own(user,'taithai_my_movies');
  if (!Array.isArray(data?.movies)) return {exists:false,source:'none',movies:[]};
  return {exists:true,source:'private',movies:await resolveTicketUrls(data.movies,user)};
}
export function subscribeMyMovieCollection(user, callback) {
  if (!user) return () => {};
  let stopped=false, last, active=false;
  const poll=async () => {
    if (active || stopped || document.hidden || auth.currentUser?.uid !== user.uid) return;
    active=true;
    try {
      const data=await own(user,'taithai_my_movies');
      const revision=JSON.stringify(data?.movies);
      if (!stopped && data?.movies && revision!==last) {
        const movies=await resolveTicketUrls(data.movies,user);
        if (!stopped && auth.currentUser?.uid===user.uid) { last=revision; callback(movies); }
      }
    } catch { /* Keep the current local collection until the next successful read. */ }
    finally { active=false; }
  };
  void poll(); const timer=setInterval(poll,15000);
  return ()=>{stopped=true; clearInterval(timer);};
}
export async function saveMyMovieCollection(user,movies) {
  if (!user) throw Error('LOGIN_REQUIRED');
  const result = await cloudMovieCollectionWithTicketImages(user,movies);
  if (result.failedImageUploads) throw Error('TICKET_UPLOAD_FAILED');
  await own(user,'taithai_save_movies',{items:result.movies,display_name:user.displayName,publish_only:false});
  return {...result,movies:await resolveTicketUrls(result.movies,user)};
}
export async function publishMovieCollection(user,movies) {
  if (user) await own(user,'taithai_save_movies',{items:cloudMovieCollection(movies),display_name:user.displayName,publish_only:true});
}


/* ==========================================
   HYRULE AUDIO CONVERTER
   JavaScript V3
   ========================================== */

const $ = id => document.getElementById(id);


/* ==========================================
   LOKALE SPEICHERUNG
   ========================================== */

function read(key, fallback) {
    try {
        return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
        return fallback;
    }
}

function save(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {}
}

let journal=[], seeds=0, blobUrl=null, csrf="", user=null, registering=false;
async function api(path, data){const r=await fetch('/api/'+path,data===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json','X-CSRF':csrf},body:JSON.stringify(data)});const d=await r.json();if(!r.ok)throw Error(d.error||'Serverfehler');return d;}
function draw(){ $('count').textContent=seeds; $('history').replaceChildren(...journal.map(i=>{const li=document.createElement('li');li.textContent=`${i.title} · ${i.quality} kbps · ${i.date.slice(0,10)}`;return li;})); const ranks=[[0,'Reisender'],[1,'Schrein-Entdecker'],[5,'Krog-Freund'],[10,'Abenteurer von Hyrule'],[25,'Meister der Klänge'],[50,'Held von Hyrule'],[100,'Legendärer Recke'],[900,'Krog-Meister']];$('rank').textContent=ranks.filter(r=>seeds>=r[0]).pop()[1];$('achievements').textContent=ranks.slice(1).map(r=>(seeds>=r[0]?'✓ ':'◇ ')+r[0]+' Samen').join(' · ');}
function apply(d){csrf=d.csrf;user=d.user;journal=d.journal||[];seeds=d.seeds||0;draw();document.querySelectorAll('.secret').forEach(b=>b.hidden=(d.discoveries||[]).includes(b.dataset.spot));}
function unlock(){ $('gate').classList.add('opened');setTimeout(()=>{$('gate').close();$('world').inert=false;},850);}
$('gate').showModal();$('gate').addEventListener('cancel',e=>e.preventDefault());api('account').then(d=>{apply(d);if(user)unlock();}).catch(e=>$('authStatus').textContent=e.message);
$('toggleAuth').onclick=()=>{registering=!registering;$('nameLabel').hidden=!registering;$('name').required=registering;$('password').autocomplete=registering?'new-password':'current-password';$('toggleAuth').textContent=registering?'Bereits ein Konto? Anmelden':'Neu registrieren';};
$('authForm').onsubmit=async e=>{e.preventDefault();$('authGo').disabled=true;try{apply(await api('auth',{register:registering,name:$('name').value,email:$('email').value,password:$('password').value}));$('password').value='';unlock();}catch(e){$('authStatus').textContent=e.message;}finally{$('authGo').disabled=false;}};
$('logout').onclick=async()=>{try{await api('logout',{});location.reload();}catch(e){alert(e.message);}};
$('clear').onclick=async()=>{if(confirm('Journal löschen?'))try{apply(await api('clear',{}));}catch(e){alert(e.message);}};
const modes=['night','day','blood'];let mode=read('hyruleMode','night');function theme(){document.body.classList.remove('day','blood');if(mode!=='night')document.body.classList.add(mode);save('hyruleMode',mode);$('mode').textContent='☾ '+({night:'Nacht',day:'Tag',blood:'Blutmond'}[mode]);}theme();$('mode').onclick=()=>{mode=modes[(modes.indexOf(mode)+1)%3];theme();};
$('wake').onclick=()=>{$('maronus').classList.remove('awake');void $('maronus').offsetWidth;$('maronus').classList.add('awake');$('sleep').textContent='!';$('speech').hidden=false;$('speech').textContent=`Ohh Hallo ${user}, du bist es! Sammel fleissig Krogsamen es gibt noch viele zu finden.`;};
document.querySelectorAll('.secret').forEach(b=>b.onclick=async()=>{try{apply(await api('discover',{spot:b.dataset.spot}));$('status').textContent='Du hast einen Krog gefunden!';}catch(e){alert(e.message);}});
let previewTimer; $('url').addEventListener('input',()=>{clearTimeout(previewTimer);$('preview').hidden=true;const url=normalizeYouTubeURL($('url').value);if(!url)return;previewTimer=setTimeout(async()=>{const id=new URL(url).searchParams.get('v');$('thumb').src='https://i.ytimg.com/vi/'+id+'/hqdefault.jpg';$('videoTitle').textContent='Sheikah-Stein scannt …';$('duration').textContent='';$('preview').hidden=false;try{const d=await api('preview?url='+encodeURIComponent(url));if(normalizeYouTubeURL($('url').value)!==url)return;$('videoTitle').textContent=d.title||'Video';$('duration').textContent=d.duration?Math.floor(d.duration/60)+':'+String(d.duration%60).padStart(2,'0'):'';}catch(e){$('videoTitle').textContent='Vorschau eingeschränkt';}},650);});
/* ==========================================
   YOUTUBE-LINK BEREINIGEN
   ========================================== */

function normalizeYouTubeURL(value) {

    try {

        const url = new URL(value.trim());

        let videoId = "";

        if (url.protocol !== "https:") {
            return null;
        }

        if (url.hostname === "youtu.be") {

            videoId = url.pathname.split("/")[1];

        } else if (
            [
                "youtube.com",
                "www.youtube.com",
                "m.youtube.com"
            ].includes(url.hostname)
        ) {

            if (url.pathname === "/watch") {

                videoId = url.searchParams.get("v");

            } else if (url.pathname.startsWith("/shorts/")) {

                videoId = url.pathname.split("/")[2];

            }

        }

        if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) {

            return null;

        }

        return "https://www.youtube.com/watch?v=" + videoId;

    } catch {

        return null;

    }

}


/* ==========================================
   SERVERVERBINDUNG ÜBERPRÜFEN
   ========================================== */

async function checkServer() {

    try {

        const response = await fetch("/api/health", {
            cache: "no-store"
        });

        if (!response.ok) {
            return false;
        }

        const data = await response.json();

        return data.status === "online";

    } catch {

        return false;

    }

}


/* ==========================================
   MP3-KONVERTIERUNG
   ========================================== */

$("form").onsubmit = async event => {

    event.preventDefault();

    const videoURL = normalizeYouTubeURL(
        $("url").value
    );

    const quality = document.querySelector(
        "input[name=quality]:checked"
    ).value;


    /* Link überprüfen */

    if (!videoURL) {

        $("status").textContent =
            "⚠ Bitte füge einen gültigen YouTube-Link ein.";

        return;

    }


    /* Nutzungsrechte überprüfen */

    if (!$("rights").checked) {

        $("status").textContent =
            "⚠ Bitte bestätige deine Nutzungsrechte.";

        return;

    }


    /* Lokale HTML-Vorschau erkennen */

    if (location.protocol === "file:") {

        $("status").textContent =
            "⚠ Starte app.py und öffne http://127.0.0.1:5000.";

        return;

    }


    /* Konvertierung vorbereiten */

    $("go").disabled = true;

    $("go").textContent =
        "◈ Shiekah-Stein wird aktiviert ...";

    $("download").hidden = true;

    $("wheel").hidden = false;

    $("progress").removeAttribute("value");

    if (blobUrl) {

        URL.revokeObjectURL(blobUrl);

        blobUrl = null;

    }


    try {

        /* Server überprüfen */

        $("status").textContent =
            "Verbindung zum Schrein wird hergestellt ...";

        const serverOnline = await checkServer();

        if (!serverOnline) {

            throw new Error(
                "Python-Server nicht erreichbar. Starte app.py und öffne http://127.0.0.1:5000."
            );

        }


        /* Konvertierung starten */

        $("status").textContent =
            "Die Audiospur wird heruntergeladen und konvertiert ...";

        const response = await fetch("/api/convert", {

            method: "POST",

            headers: {
                "Content-Type": "application/json", "X-CSRF": csrf
            },

            body: JSON.stringify({

                url: videoURL,

                quality: quality,

                rights: true

            })

        });


        /* Serverfehler auswerten */

        if (!response.ok) {

            const error = await response.json().catch(
                () => ({
                    error: `Serverfehler: HTTP ${response.status}`
                })
            );

            throw new Error(
                error.error || "Konvertierung fehlgeschlagen."
            );

        }


        /* MP3-Datei überprüfen */

        const contentType =
            response.headers.get("Content-Type") || "";

        if (!contentType.includes("audio/mpeg")) {

            throw new Error(
                "Der Server hat keine gültige MP3-Datei zurückgegeben."
            );

        }


        /* Videotitel übernehmen */

        let title = "Hyrule Audio";

        try {

            title = decodeURIComponent(
                response.headers.get("X-Audio-Title")
                || "Hyrule Audio"
            );

        } catch {}


        /* Download vorbereiten */

        const blob = await response.blob();

        if (blob.size === 0) {

            throw new Error(
                "Die MP3-Datei ist leer."
            );

        }

        blobUrl = URL.createObjectURL(blob);

        $("download").href = blobUrl;

        $("download").download =
            title.replace(/[\\/:*?"<>|]/g, "_") + ".mp3";

        $("download").hidden = false;


        /* Krog-Samen hinzufügen */

        try {apply(await api('account'));} catch(e) {console.error(e);}
        $('maronus').classList.add('awake');
        $('download').classList.remove('opened');
        /* Erfolgsmeldung */

        $("status").textContent =
            "✦ Schrein abgeschlossen! Du erhältst einen Krog-Samen.";

        $("progress").max = 100;

        $("progress").value = 100;

    } catch (error) {

        $("status").textContent =
            "⚠ " + error.message;

        $("wheel").hidden = true;

        console.error("Konvertierungsfehler:", error);

    } finally {

        $("go").disabled = false;

        $("go").textContent =
            "◈ Konvertierung starten";

        $("wheel").hidden = true;

    }

};

$("download").addEventListener("click",()=>$("download").classList.add("opened"));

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

let journal = read("hyruleJournalV2", []);
let seeds = read("hyruleSeedsV2", 0);
let blobUrl = null;


/* ==========================================
   ABENTEUERJOURNAL
   ========================================== */

function draw() {

    $("count").textContent = seeds;

    $("history").replaceChildren(

        ...journal.map(item => {

            const li = document.createElement("li");

            li.textContent =
                `${item.title} · ${item.quality} kbps · ${item.date}`;

            return li;

        })

    );

    save("hyruleJournalV2", journal);
    save("hyruleSeedsV2", seeds);

}

draw();


/* ==========================================
   TAG- UND NACHTMODUS
   ========================================== */

document.body.classList.toggle(
    "day",
    read("hyruleDayV2", false)
);

$("mode").onclick = () => {

    document.body.classList.toggle("day");

    save(
        "hyruleDayV2",
        document.body.classList.contains("day")
    );

};


/* ==========================================
   JOURNAL LÖSCHEN
   ========================================== */

$("clear").onclick = () => {

    if (confirm("Möchtest du dein Abenteuerjournal löschen?")) {

        journal = [];

        draw();

    }

};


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

    $("progress").hidden = false;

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
                "Content-Type": "application/json"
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

        seeds++;


        /* Abenteuerjournal aktualisieren */

        journal.unshift({

            title: title,

            quality: quality,

            date: new Date().toLocaleDateString("de-CH")

        });

        journal = journal.slice(0, 30);

        draw();


        /* Erfolgsmeldung */

        $("status").textContent =
            "✦ Schrein abgeschlossen! Du erhältst einen Krog-Samen.";

        $("progress").max = 100;

        $("progress").value = 100;

    } catch (error) {

        $("status").textContent =
            "⚠ " + error.message;

        $("progress").hidden = true;

        console.error("Konvertierungsfehler:", error);

    } finally {

        $("go").disabled = false;

        $("go").textContent =
            "◈ Konvertierung starten";

        $("progress").hidden = true;

    }

};

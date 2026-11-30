/*
    @UPDATEURL: https://codeberg.org/api/v1/repos/Amelinyaa/aviaStuff/raw/plugins/dist/File_Syntaxer.js
    @VERSION: 1.7

    Title: File Syntaxer
    Author: Amelia#2716
    Description:
        Adds syntax highlighting to embedded files
    Changes:
        1.7:
            - Fixed JSON not being highlighted
        1.6:
            - Updated selector for new CSS
        1.5:
            - Add support for system theme, using old method as fallback
            - Fixed async issue with Promise
        1.4:
            - Changed how code is found, to increase compatibility (Thanks 0simp)
        1.3:
            - More accurate darkmode detection (Thanks AvaLilac)
        1.2:
            - Allow anchor to be in any position, not only last
        1.1:
            - Will only load once
*/

(async function () {
    if (window.__FILE_SYNTAXER__) return;
    window.__FILE_SYNTAXER__ = true;

    async function isDarkMode() {
        /* Thanks to AvaLilac for this */
        return new Promise((resolve) => {
            const req = indexedDB.open("localforage");
            req.onsuccess = () =>
                req.result
                    .transaction("keyvaluepairs")
                    .objectStore("keyvaluepairs")
                    .get("theme")
                    .onsuccess = (e) => {
                        let theme = e.target.result?.mode ?? "system";

                        if (theme === "system") {
                            resolve(
                                window.matchMedia(
                                    "(prefers-color-scheme: dark)",
                                ).matches,
                            );
                        } else {
                            resolve(theme === "dark");
                        }
                    };
        });
    }

    function applySyntaxHighlighting(darkmode = true) {
        const mimeTypes = {
            "txt": "text/plain",
            "html": "text/html",
            "htm": "text/html",
            "css": "text/css",
            "js": "text/javascript",
            "mjs": "text/javascript",
            // HACKFIX: while json should be 'application/json', a bug in monaco requires this workaround
            // see: https://github.com/microsoft/monaco-editor/issues/3105#issuecomment-1146773565
            "json": "text/javascript",
            "xml": "application/xml",
            "csv": "text/csv",
            "yaml": "application/x-yaml",
            "yml": "application/x-yaml",
            "md": "text/markdown",
            "svg": "image/svg+xml",
            "php": "application/x-httpd-php",
            "py": "text/x-python",
            "java": "text/x-java-source",
            "c": "text/x-c",
            "cpp": "text/x-c++src",
            "ts": "text/typescript",
            "tsx": "text/typescript-jsx",
            "jsx": "text/jsx",
            "sh": "application/x-sh",
            "sql": "application/sql",
        };

        const extensionsLanguageName = {
            "ts": "typescript",
            "json": "json",
        };

        const codes = document.querySelectorAll(`
            .app_body .group > div:not(.Toolbar) > div:nth-child(2) > div:last-child > div > div:has(> pre > code:not([key]))
        `);

        for (const code of codes) {
            const anchor = code.parentElement.firstElementChild.querySelector(
                "a[target][download]",
            );
            if (!anchor) continue;

            const fileName = anchor.getAttribute("download");
            if (!fileName) continue;

            const fileNameParts = fileName.split(".");
            if (fileNameParts.length < 2) continue;

            const fileNameExtension = fileNameParts[fileNameParts.length - 1].toLowerCase();

            const mimeType = mimeTypes[fileNameExtension];
            if (!mimeType) continue;

            const actualCode = code.getElementsByTagName("code")[0];
            if (actualCode.getAttribute("highlighted")) continue;
            actualCode.setAttribute("highlighted", true);

            if (
                extensionsLanguageName[fileNameExtension] &&
                !actualCode.getAttribute("data-lang")
            ) {
                actualCode.setAttribute("data-lang", extensionsLanguageName[fileNameExtension]);
            }

            window.monaco.editor.colorizeElement(actualCode, {
                mimeType: mimeType,
                theme: darkmode ? "vs-dark" : "vs-light",
            });
        }
    }

    const isDark = await isDarkMode();

    new MutationObserver(() => {
        setTimeout(() => applySyntaxHighlighting(isDark), 300);
    }).observe(document.body, { childList: true, subtree: true });

    applySyntaxHighlighting(isDark);
})();

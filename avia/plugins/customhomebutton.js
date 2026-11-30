/*
  @UPDATEURL: https://codeberg.org/0simp/AviaPlugins/raw/branch/main/CustomHomeButton.js
  @VERSION: 1.1
*/

(function () {
  if (window.__CUSTOM_HOME_BUTTON__) return;
  window.__CUSTOM_HOME_BUTTON__ = true;

  function apply() {
    if(!document.getElementsByClassName('homebutton').item(0)){
        const homebuttonelement = [...document.querySelectorAll(`span[class*='material-symbols-outlined']`)].find(e=>e.textContent=='home')?.parentElement.parentElement
        if(homebuttonelement){
            homebuttonelement.removeChild(homebuttonelement.firstChild)
            homebuttonelement.setAttribute('class','homebutton')  
        } 
    }
  }

  const observer = new MutationObserver(() => {
    apply();
  });

  function init() {
    apply();
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  }

  if (document.body) {
    init();
  } else {
    requestAnimationFrame(init);
  }
})()
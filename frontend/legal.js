/* Keep the footer copyright year current on the static legal pages. */
(function () {
  var el = document.getElementById('copyright-year');
  if (el) el.textContent = new Date().getFullYear();
})();

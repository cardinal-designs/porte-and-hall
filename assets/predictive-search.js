/**
 * <predictive-search>
 **/
if (!customElements.get('predictive-search')) {
  class PredictiveSearch extends HTMLElement {
    static MIN_LENGTH = 2;
    static DEBOUNCE_MS = 250;

    connectedCallback() {
      if (this.initialized) {
        document.addEventListener('click', this.onDocumentClick);
        return;
      }
      this.initialized = true;

      this.input = this.querySelector('input[type="search"]');
      this.form = this.querySelector('form');
      this.results = this.querySelector('[data-predictive-search]');
      this.status = this.querySelector('[data-predictive-search-status]');
      if (!this.input || !this.results) return;

      this.cache = new Map();
      this.abortController = null;
      this.activeIndex = -1;
      this.uid = this.results.id || `PredictiveSearch-${Math.random().toString(36).slice(2, 8)}`;
      this.results.id = this.uid;

      this.onInput = this.debounce(this.onInput.bind(this), PredictiveSearch.DEBOUNCE_MS);
      this.onDocumentClick = this.onDocumentClick.bind(this);

      this.input.addEventListener('input', this.onInput);
      this.input.addEventListener('focus', this.onFocus.bind(this));
      this.addEventListener('keydown', this.onKeydown.bind(this));
      this.form?.addEventListener('submit', this.onSubmit.bind(this));
      this.results.addEventListener('mousemove', this.onHover.bind(this));

      ['mouseover', 'touchstart'].forEach((type) => {
        this.results.addEventListener(
          type,
          (event) => {
            if (event.target.closest('.product-card__image')) event.stopPropagation();
          },
          { passive: true }
        );
      });
      document.addEventListener('click', this.onDocumentClick);
    }

    disconnectedCallback() {
      document.removeEventListener('click', this.onDocumentClick);
    }

    get query() {
      return this.input.value.trim();
    }

    get options() {
      return Array.from(this.results.querySelectorAll('[data-predictive-option]'));
    }

    get isOpen() {
      return !this.results.hidden;
    }

    onInput() {
      const query = this.query;
      if (query.length < PredictiveSearch.MIN_LENGTH) {
        this.close(true);
        return;
      }
      this.fetchResults(query);
    }

    onFocus() {
      const query = this.query;
      if (query.length < PredictiveSearch.MIN_LENGTH) return;
      if (this.results.dataset.query === query && this.results.innerHTML.trim()) {
        this.open();
      } else {
        this.fetchResults(query);
      }
    }

    onSubmit(event) {
      if (!this.query) {
        event.preventDefault();
        this.input.focus();
        return;
      }
      const selected = this.options[this.activeIndex];
      if (selected && this.isOpen) {
        const link = selected.matches('a[href]') ? selected : selected.querySelector('a[href]');
        if (link) {
          event.preventDefault();
          link.click();
        }
      }
    }

    onDocumentClick(event) {
      if (!this.contains(event.target)) this.close();
    }

    onHover(event) {
      const option = event.target.closest('[data-predictive-option]');
      if (!option || option.matches('.predictive-search__product')) return;
      const index = this.options.indexOf(option);
      if (index !== this.activeIndex) this.setActive(index, false);
    }

    onKeydown(event) {
      switch (event.key) {
        case 'ArrowDown':
          if (!this.isOpen) return;
          event.preventDefault();
          this.move(1);
          break;
        case 'ArrowUp':
          if (!this.isOpen) return;
          event.preventDefault();
          this.move(-1);
          break;
        case 'Escape':
          if (this.isOpen) {
            event.preventDefault();
            this.close();
            this.input.focus();
          } else {
            this.dispatchEvent(new CustomEvent('predictive-search:escape', { bubbles: true }));
          }
          break;
        case 'Tab':
          this.close();
          break;
      }
    }

    move(step) {
      const options = this.options;
      if (!options.length) return;
      let next = this.activeIndex + step;
      if (next < -1) next = options.length - 1;
      if (next >= options.length) next = -1;
      this.setActive(next, true);
    }

    setActive(index, scroll) {
      const options = this.options;
      options.forEach((option, i) => option.setAttribute('aria-selected', i === index ? 'true' : 'false'));
      this.activeIndex = index;
      const active = options[index];
      if (active) {
        this.input.setAttribute('aria-activedescendant', active.id);
        if (scroll) active.scrollIntoView({ block: 'nearest' });
      } else {
        this.input.removeAttribute('aria-activedescendant');
      }
    }

    async fetchResults(query) {
      if (this.cache.has(query)) {
        this.render(query, this.cache.get(query));
        return;
      }

      this.abortController?.abort();
      this.abortController = new AbortController();
      this.classList.add('is-loading');

      const params = new URLSearchParams({
        q: query,
        section_id: 'predictive-search',
        'resources[type]': 'product,collection,page,query',
        'resources[limit]': '8',
        'resources[limit_scope]': 'each',
        'resources[options][unavailable_products]': 'last',
      });
      const base = (window.routes && window.routes.predictive_search_url) || '/search/suggest';

      try {
        const response = await fetch(`${base}?${params.toString()}`, { signal: this.abortController.signal });
        if (!response.ok) throw new Error(`Predictive search failed: ${response.status}`);
        const text = await response.text();
        const html = new DOMParser()
          .parseFromString(text, 'text/html')
          .querySelector('#shopify-section-predictive-search');
        const markup = html ? html.innerHTML : '';
        this.cache.set(query, markup);
        // Ignore stale responses if the user kept typing.
        if (this.query === query) this.render(query, markup);
      } catch (error) {
        if (error.name !== 'AbortError') this.close(true);
      } finally {
        this.classList.remove('is-loading');
      }
    }

    render(query, markup) {
      this.results.innerHTML = markup;
      this.results.dataset.query = query;
      this.options.forEach((option, i) => {
        option.id = `${this.uid}-option-${i}`;
        option.tabIndex = -1;
      });
      this.activeIndex = -1;
      this.input.removeAttribute('aria-activedescendant');

      if (this.status) {
        const count = this.results.querySelector('[data-predictive-search-count]');
        this.status.textContent = count ? count.textContent.trim() : '';
      }

      if (markup.trim()) this.open();
      else this.close();
    }

    open() {
      this.results.hidden = false;
      this.input.setAttribute('aria-expanded', 'true');
      this.setAttribute('open', '');
      // Header dropdown: lock page scroll while results are showing (matches the Rebuy dropdown).
      if (this.closest('.header__search')) document.documentElement.classList.add('predictive-search-lock');
    }

    close(clear = false) {
      this.abortController?.abort();
      this.results.hidden = true;
      this.input.setAttribute('aria-expanded', 'false');
      this.input.removeAttribute('aria-activedescendant');
      this.removeAttribute('open');
      document.documentElement.classList.remove('predictive-search-lock');
      this.activeIndex = -1;
      if (clear) {
        this.results.innerHTML = '';
        delete this.results.dataset.query;
        if (this.status) this.status.textContent = '';
      }
    }

    debounce(fn, wait) {
      let timer;
      return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), wait);
      };
    }
  }

  customElements.define('predictive-search', PredictiveSearch);
}

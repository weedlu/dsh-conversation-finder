/**
 * Client half of the conversation finder.
 *
 * Adds a find control to the conversation header, a find bar above the
 * composer, and a "find in conversation" action to the text-selection pill.
 * Search is a literal, case-insensitive scan over the text currently rendered
 * in the conversation; matches are highlighted with the CSS Custom Highlight
 * API and the current match is scrolled into view.
 */
window.__ModuleLoader__.load({
  id: 'dsh-conversation-finder',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const NS = 'conversationFinder';
    const STYLE_ID = 'dsh-conversation-finder-style';
    const HIGHLIGHT_ALL = 'dsh-conversation-finder-all';
    const HIGHLIGHT_CURRENT = 'dsh-conversation-finder-current';
    const MAX_MATCHES = 5000;
    const SEARCH_SCOPE_SELECTOR = '[data-chat-node-key]';
    const SKIP_SELECTOR = [
      '[data-composer-seat]',
      '[data-conversation-finder]',
      '[contenteditable="true"]',
      '[hidden]',
      '.katex-mathml',
      '.sr-only',
      '[data-text-interaction-exclude]',
      'input',
      'textarea',
      'select',
      'script',
      'style',
      'noscript',
    ].join(',');

    const zh = {
      'button.label': '在对话中查找',
      'button.title': '在对话中查找',
      'find.placeholder': '在当前对话中查找…',
      'find.inputLabel': '在当前对话中查找',
      'find.noMatches': '无匹配',
      'find.prev': '上一个匹配',
      'find.next': '下一个匹配',
      'find.close': '关闭查找',
      'selection.action': '在对话中查找',
      'shortcut.label': '在对话中查找',
    };
    const en = {
      'button.label': 'Find in conversation',
      'button.title': 'Find in conversation',
      'find.placeholder': 'Find in this conversation…',
      'find.inputLabel': 'Find in this conversation',
      'find.noMatches': 'No matches',
      'find.prev': 'Previous match',
      'find.next': 'Next match',
      'find.close': 'Close find',
      'selection.action': 'Find in conversation',
      'shortcut.label': 'Find in conversation',
    };

    /* ---- shared per-session state: header action, bar, selection action and shortcut ---- */
    const EMPTY = Object.freeze({ open: false, query: '', focusToken: 0, anchor: null });
    const states = new Map();
    const listeners = new Set();
    let focusToken = 0;
    const snapshotOf = (sessionId) => states.get(sessionId) || EMPTY;
    const publish = () => {
      for (const listener of Array.from(listeners)) {
        try {
          listener();
        } catch (error) {
          console.error('conversation-finder listener failed:', error);
        }
      }
    };
    const update = (sessionId, patch) => {
      states.set(sessionId, { ...snapshotOf(sessionId), ...patch });
      publish();
    };
    const finder = {
      snapshot: snapshotOf,
      subscribe(listener) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      open(sessionId, query, anchor) {
        if (!sessionId) return;
        focusToken += 1;
        const previous = snapshotOf(sessionId);
        update(sessionId, {
          open: true,
          query: query === undefined ? previous.query : query,
          focusToken,
          anchor: anchor === undefined ? null : anchor,
        });
      },
      close(sessionId) {
        if (sessionId) update(sessionId, { open: false, anchor: null });
      },
      toggle(sessionId) {
        if (snapshotOf(sessionId).open) finder.close(sessionId);
        else finder.open(sessionId);
      },
      setQuery(sessionId, query) {
        if (sessionId) update(sessionId, { query, anchor: null });
      },
      clearAnchor(sessionId) {
        if (sessionId && snapshotOf(sessionId).anchor !== null) update(sessionId, { anchor: null });
      },
    };

    let localeService = null;
    const translate = (key, params) => {
      try {
        return localeService === null ? key : localeService.bind(NS)(key, params);
      } catch (error) {
        return key;
      }
    };

    function useT() {
      const [, bump] = React.useState(0);
      React.useEffect(() => {
        if (localeService === null) return undefined;
        return localeService.subscribe(() => bump((value) => value + 1));
      }, []);
      return translate;
    }

    function useFinder(sessionId) {
      const [snap, setSnap] = React.useState(() => snapshotOf(sessionId));
      React.useEffect(() => {
        setSnap(snapshotOf(sessionId));
        return finder.subscribe(() => setSnap(snapshotOf(sessionId)));
      }, [sessionId]);
      return snap;
    }

    /* ---- icons ---- */
    function SearchIcon({ size }) {
      return h(
        'svg',
        { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('circle', { cx: 7, cy: 7, r: 4.4, stroke: 'currentColor', strokeWidth: 1.4 }),
        h('path', { d: 'M10.3 10.3 14 14', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }),
      );
    }

    function ChevronIcon({ direction }) {
      const d = direction === 'up' ? 'M4 10l4-4 4 4' : 'M4 6l4 4 4-4';
      return h(
        'svg',
        { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d, stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      );
    }

    function CloseIcon() {
      return h(
        'svg',
        { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M4 4l8 8M12 4l-8 8', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }),
      );
    }

    /* ---- search helpers ---- */
    const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    function supportsHighlight() {
      return typeof window !== 'undefined'
        && typeof window.Highlight === 'function'
        && typeof CSS !== 'undefined'
        && CSS !== null
        && CSS.highlights !== undefined
        && CSS.highlights !== null
        && typeof CSS.highlights.set === 'function';
    }

    function clearHighlights() {
      if (!supportsHighlight()) return;
      try {
        CSS.highlights.delete(HIGHLIGHT_ALL);
        CSS.highlights.delete(HIGHLIGHT_CURRENT);
      } catch (error) {
        // A stale highlight instance is harmless; the next search replaces it.
      }
    }

    function applyHighlights(ranges, activeIndex) {
      if (!supportsHighlight()) return;
      try {
        const all = new window.Highlight();
        for (const range of ranges) all.add(range);
        const current = new window.Highlight();
        if (activeIndex >= 0 && ranges[activeIndex] !== undefined) current.add(ranges[activeIndex]);
        CSS.highlights.set(HIGHLIGHT_ALL, all);
        CSS.highlights.set(HIGHLIGHT_CURRENT, current);
      } catch (error) {
        // Highlighting is progressive; scrolling to the match still works.
      }
    }

    function revealRange(range) {
      const start = range.startContainer;
      const element = start.nodeType === Node.ELEMENT_NODE ? start : start.parentElement;
      if (element === null || element === undefined) return;
      if (typeof element.scrollIntoView !== 'function') return;
      const reduce = typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      element.scrollIntoView({
        block: 'center',
        inline: 'nearest',
        behavior: reduce ? 'auto' : 'smooth',
      });
    }

    function collectMatches(content, query) {
      const ranges = [];
      let expression;
      try {
        expression = new RegExp(escapeRegExp(query), 'gi');
      } catch (error) {
        return ranges;
      }
      const visibleCache = new Map();
      const visible = (parent) => {
        const cached = visibleCache.get(parent);
        if (cached !== undefined) return cached;
        const style = window.getComputedStyle(parent);
        const result = style.display !== 'none'
          && style.visibility !== 'hidden'
          && parent.getClientRects().length > 0;
        visibleCache.set(parent, result);
        return result;
      };
      const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const parent = node.parentElement;
          if (parent === null) return NodeFilter.FILTER_REJECT;
          if (parent.closest(SKIP_SELECTOR) !== null) return NodeFilter.FILTER_REJECT;
          if (parent.closest('[aria-hidden="true"]:not(.katex-html)') !== null) return NodeFilter.FILTER_REJECT;
          const button = parent.closest('button');
          if (button !== null && (button.parentElement === null || button.parentElement.tagName !== 'CODE')) {
            return NodeFilter.FILTER_REJECT;
          }
          if (parent.closest(SEARCH_SCOPE_SELECTOR) === null) return NodeFilter.FILTER_REJECT;
          if (!visible(parent)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        },
      });
      let node = walker.nextNode();
      while (node !== null) {
        const text = node.data;
        if (text.length > 0) {
          expression.lastIndex = 0;
          let match = expression.exec(text);
          while (match !== null) {
            if (match[0].length === 0) {
              expression.lastIndex += 1;
              match = expression.exec(text);
              continue;
            }
            const range = document.createRange();
            range.setStart(node, match.index);
            range.setEnd(node, match.index + match[0].length);
            ranges.push(range);
            if (ranges.length >= MAX_MATCHES) return ranges;
            match = expression.exec(text);
          }
        }
        node = walker.nextNode();
      }
      return ranges;
    }

    function chooseInitialIndex(ranges, anchor, content) {
      if (ranges.length === 0) return -1;
      if (anchor === null || anchor === undefined) return 0;
      try {
        const start = anchor.startContainer;
        if (start === null || start === undefined || !content.contains(start)) return 0;
        for (let index = 0; index < ranges.length; index += 1) {
          if (ranges[index].compareBoundaryPoints(Range.START_TO_START, anchor) >= 0) return index;
        }
      } catch (error) {
        // A detached selection anchor falls back to the first match.
      }
      return 0;
    }

    function sameMatchIndex(ranges, previous) {
      if (previous === null || previous === undefined) return -1;
      for (let index = 0; index < ranges.length; index += 1) {
        const range = ranges[index];
        if (range.startContainer === previous.startContainer
          && range.startOffset === previous.startOffset
          && range.endContainer === previous.endContainer
          && range.endOffset === previous.endOffset) return index;
      }
      return -1;
    }

    /* ---- components ---- */
    function FindButton({ sessionId }) {
      const state = useFinder(sessionId);
      const tt = useT();
      return h(
        'button',
        {
          type: 'button',
          className: 'dsh-conversation-finder-button',
          title: tt('button.title'),
          'aria-label': tt('button.label'),
          'aria-expanded': state.open,
          'data-open': state.open ? 'true' : undefined,
          onClick: () => finder.toggle(sessionId),
        },
        h(SearchIcon, { size: 16 }),
      );
    }

    function FindBar({ sessionId }) {
      const state = useFinder(sessionId);
      const tt = useT();
      const trimmedQuery = state.query.trim();
      const rootRef = React.useRef(null);
      const inputRef = React.useRef(null);
      const rangesRef = React.useRef([]);
      const indexRef = React.useRef(-1);
      const searchedQueryRef = React.useRef('');
      const anchorRef = React.useRef(null);
      const restoreRef = React.useRef(null);
      const wasOpenRef = React.useRef(false);
      const [result, setResult] = React.useState({ query: '', total: 0, index: -1 });

      const run = React.useCallback((options) => {
        const reset = options !== undefined && options.reset === true;
        const scroll = options !== undefined && options.scroll === true;
        const root = rootRef.current;
        const content = root === null ? null : root.closest('[data-conversation-content]');
        const query = trimmedQuery;
        if (!state.open || content === null || query === '') {
          rangesRef.current = [];
          indexRef.current = -1;
          searchedQueryRef.current = '';
          clearHighlights();
          setResult({ query: '', total: 0, index: -1 });
          return;
        }
        const previous = rangesRef.current[indexRef.current];
        const ranges = collectMatches(content, query);
        rangesRef.current = ranges;
        searchedQueryRef.current = query;
        if (reset) {
          const anchor = anchorRef.current;
          indexRef.current = chooseInitialIndex(ranges, anchor, content);
          if (anchor !== null && anchor !== undefined) {
            anchorRef.current = null;
            finder.clearAnchor(sessionId);
          }
        } else {
          const preserved = sameMatchIndex(ranges, previous);
          if (preserved >= 0) indexRef.current = preserved;
          else if (indexRef.current < 0 || indexRef.current >= ranges.length) {
            indexRef.current = ranges.length > 0 ? 0 : -1;
          }
        }
        applyHighlights(ranges, indexRef.current);
        setResult({ query, total: ranges.length, index: indexRef.current });
        if (scroll && indexRef.current >= 0) revealRange(ranges[indexRef.current]);
      }, [sessionId, state.open, trimmedQuery]);

      React.useEffect(() => {
        anchorRef.current = state.anchor;
      }, [state.anchor]);

      React.useEffect(() => {
        if (!state.open) return undefined;
        if (trimmedQuery === '') {
          run({ reset: true, scroll: false });
          return undefined;
        }
        const timer = window.setTimeout(() => run({ reset: true, scroll: true }), 120);
        return () => window.clearTimeout(timer);
      }, [sessionId, state.open, trimmedQuery, run]);

      React.useEffect(() => {
        if (!state.open || trimmedQuery === '') return undefined;
        const root = rootRef.current;
        const content = root === null ? null : root.closest('[data-conversation-content]');
        if (content === null) return undefined;
        let timer = 0;
        const relevant = (record) => {
          const target = record.target;
          const element = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
          return element !== null && element !== undefined
            && element.closest('[data-composer-seat]') === null;
        };
        const observer = new MutationObserver((records) => {
          if (timer !== 0 || !records.some(relevant)) return;
          timer = window.setTimeout(() => {
            timer = 0;
            run({ reset: false, scroll: false });
          }, 150);
        });
        observer.observe(content, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeFilter: ['hidden', 'aria-hidden', 'style', 'class', 'data-turn-process-hidden'],
        });
        return () => {
          observer.disconnect();
          if (timer !== 0) window.clearTimeout(timer);
        };
      }, [sessionId, state.open, trimmedQuery, run]);

      React.useEffect(() => {
        if (!state.open) return undefined;
        const root = rootRef.current;
        const active = document.activeElement;
        if (active !== null && active !== undefined
          && (root === null || !root.contains(active))) {
          restoreRef.current = active;
        }
        const frame = window.requestAnimationFrame(() => {
          const input = inputRef.current;
          if (input === null || input === undefined) return;
          input.focus({ preventScroll: true });
          input.select();
        });
        return () => window.cancelAnimationFrame(frame);
      }, [sessionId, state.open, state.focusToken]);

      React.useEffect(() => {
        if (state.open) {
          wasOpenRef.current = true;
          return undefined;
        }
        rangesRef.current = [];
        indexRef.current = -1;
        searchedQueryRef.current = '';
        anchorRef.current = null;
        clearHighlights();
        setResult({ query: '', total: 0, index: -1 });
        if (wasOpenRef.current) {
          wasOpenRef.current = false;
          const target = restoreRef.current;
          restoreRef.current = null;
          if (target !== null && target !== undefined && target.isConnected
            && typeof target.focus === 'function') {
            try {
              target.focus({ preventScroll: true });
            } catch (error) {
              // The invoking control may have unmounted while the bar was open.
            }
          }
        }
        return undefined;
      }, [sessionId, state.open]);

      React.useEffect(() => () => {
        rangesRef.current = [];
        indexRef.current = -1;
        searchedQueryRef.current = '';
        clearHighlights();
      }, []);

      if (!state.open) return null;

      const step = (delta) => {
        const ranges = rangesRef.current;
        if (ranges.length === 0 || searchedQueryRef.current !== trimmedQuery) return;
        let next = indexRef.current + delta;
        if (next < 0) next = ranges.length - 1;
        if (next >= ranges.length) next = 0;
        indexRef.current = next;
        applyHighlights(ranges, next);
        setResult({ query: searchedQueryRef.current, total: ranges.length, index: next });
        revealRange(ranges[next]);
      };

      const onKeyDown = (event) => {
        const native = event.nativeEvent;
        if (native !== null && native !== undefined && (native.isComposing || native.keyCode === 229)) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          finder.close(sessionId);
          return;
        }
        if (event.key === 'Enter' && event.target === inputRef.current) {
          event.preventDefault();
          event.stopPropagation();
          step(event.shiftKey ? -1 : 1);
        }
      };

      const current = result.query === trimmedQuery;
      const suffix = result.total >= MAX_MATCHES ? '+' : '';
      const countText = trimmedQuery === ''
        ? ''
        : (!current
          ? ''
          : (result.total > 0 && result.index >= 0
            ? `${result.index + 1}/${result.total}${suffix}`
            : tt('find.noMatches')));
      const noMatches = !current || result.total === 0;

      return h(
        'div',
        {
          ref: rootRef,
          className: 'dsh-conversation-finder-bar',
          'data-conversation-finder': '',
          role: 'search',
          'aria-label': tt('find.inputLabel'),
          onKeyDown,
        },
        h('span', { className: 'dsh-conversation-finder-lead', 'aria-hidden': true }, h(SearchIcon, { size: 14 })),
        h('input', {
          ref: inputRef,
          className: 'dsh-conversation-finder-input',
          type: 'text',
          value: state.query,
          placeholder: tt('find.placeholder'),
          'aria-label': tt('find.inputLabel'),
          autoComplete: 'off',
          spellCheck: false,
          inputMode: 'search',
          onChange: (event) => finder.setQuery(sessionId, event.target.value),
        }),
        h(
          'span',
          { className: 'dsh-conversation-finder-count', role: 'status', 'aria-live': 'polite' },
          countText,
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'dsh-conversation-finder-icon-button',
            title: tt('find.prev'),
            'aria-label': tt('find.prev'),
            disabled: noMatches,
            onClick: () => step(-1),
          },
          h(ChevronIcon, { direction: 'up' }),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'dsh-conversation-finder-icon-button',
            title: tt('find.next'),
            'aria-label': tt('find.next'),
            disabled: noMatches,
            onClick: () => step(1),
          },
          h(ChevronIcon, { direction: 'down' }),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'dsh-conversation-finder-icon-button',
            title: tt('find.close'),
            'aria-label': tt('find.close'),
            onClick: () => finder.close(sessionId),
          },
          h(CloseIcon),
        ),
      );
    }

    function SelectionAction({ sessionId, readText, clearSelection, dismiss }) {
      const tt = useT();
      const onClick = () => {
        let text = '';
        try {
          text = typeof readText === 'function' ? readText() || '' : '';
        } catch (error) {
          text = '';
        }
        const firstLine = text.replace(/\r\n?/g, '\n').split('\n')
          .map((line) => line.trim())
          .find((line) => line !== '') || '';
        const query = firstLine.slice(0, 200);
        if (query === '') {
          if (typeof clearSelection === 'function') clearSelection();
          if (typeof dismiss === 'function') dismiss();
          return;
        }
        const selection = window.getSelection();
        const anchor = selection !== null && selection.rangeCount > 0
          ? selection.getRangeAt(0).cloneRange()
          : null;
        finder.open(sessionId, query, anchor);
        if (typeof clearSelection === 'function') clearSelection();
        if (typeof dismiss === 'function') dismiss();
      };
      return h(
        'button',
        {
          type: 'button',
          className: 'dsh-conversation-finder-selection',
          onPointerDown: (event) => event.preventDefault(),
          onClick,
        },
        tt('selection.action'),
      );
    }

    /* ---- styles ---- */
    function ensureStyle() {
      const existing = document.getElementById(STYLE_ID);
      if (existing !== null) return existing;
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = [
        '.dsh-conversation-finder-button{display:inline-flex;flex:0 0 auto;align-items:center;justify-content:center;width:28px;height:28px;padding:0;margin:0;border:0;border-radius:var(--dsw-radius-sm);color:var(--dsw-alias-label-secondary);background:transparent;cursor:pointer;}',
        '@media (hover:hover){.dsh-conversation-finder-button:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);}}',
        '.dsh-conversation-finder-button[data-open="true"]{color:var(--dsw-alias-brand-primary);}',
        '.dsh-conversation-finder-button:focus-visible,.dsh-conversation-finder-icon-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}',
        '.dsh-conversation-finder-button svg,.dsh-conversation-finder-icon-button svg{display:block;}',
        '.dsh-conversation-finder-bar{box-sizing:border-box;flex:none;display:flex;align-items:center;gap:6px;width:calc(100% - var(--dsh-composer-side-clearance) - var(--dsh-composer-side-clearance) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset));max-width:calc(var(--dsh-composer-card-max-width) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset) - var(--dsh-composer-dock-inset));margin:0 auto;padding:6px 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:var(--dsw-font-xs-13);}',
        '.dsh-conversation-finder-bar:focus-within{border-color:var(--dsw-alias-border-l2);}',
        '.dsh-conversation-finder-lead{display:inline-flex;flex:0 0 auto;align-items:center;color:var(--dsw-alias-label-secondary);}',
        '.dsh-conversation-finder-input{flex:1 1 auto;min-width:0;height:26px;padding:0 2px;border:0;outline:0;background:transparent;color:inherit;font:inherit;}',
        '.dsh-conversation-finder-input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;border-radius:var(--dsw-radius-sm);}',
        '.dsh-conversation-finder-input::placeholder{color:var(--dsw-alias-label-secondary);opacity:.75;}',
        '.dsh-conversation-finder-count{flex:0 0 auto;min-width:40px;text-align:right;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:nowrap;}',
        '.dsh-conversation-finder-icon-button{display:inline-flex;flex:0 0 auto;align-items:center;justify-content:center;width:26px;height:26px;padding:0;margin:0;border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;}',
        '@media (hover:hover){.dsh-conversation-finder-icon-button:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);}}',
        '.dsh-conversation-finder-icon-button:disabled{opacity:.4;cursor:default;}',
        '.dsh-conversation-finder-selection{padding:5px 10px;border:0;border-radius:0;background:transparent;color:var(--dsw-alias-label-primary);font:var(--dsw-font-xs-13);white-space:nowrap;cursor:pointer;}',
        '.dsh-conversation-finder-selection:focus-visible{background:var(--dsw-alias-button-floating-hover);}',
        '@media (hover:hover){.dsh-conversation-finder-selection:hover{background:var(--dsw-alias-button-floating-hover);}}',
        '::highlight(dsh-conversation-finder-all){background-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 26%,transparent);}',
        '::highlight(dsh-conversation-finder-current){background-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);}',
      ].join('');
      document.head.appendChild(style);
      return style;
    }

    return {
      inject: ['locale', 'slots'],
      apply(ctx) {
        localeService = ctx.locale;
        const tt = (key, params) => {
          try {
            return ctx.locale.bind(NS)(key, params);
          } catch (error) {
            return key;
          }
        };
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'conversation-finder: locale');
        ctx.effect(() => {
          const styleNode = ensureStyle();
          return () => {
            styleNode.remove();
          };
        }, 'conversation-finder: style');

        ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
          name: 'conversation.session.header.actions',
          id: 'conversation-finder.button',
          order: 40,
          label: () => tt('button.label'),
        }, FindButton));

        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock',
          id: 'conversation-finder.bar',
          order: 30,
          label: () => tt('find.inputLabel'),
        }, FindBar));

        ctx.slots.inject('conversation.chat.selection-actions', () => ctx.slots.register({
          name: 'conversation.chat.selection-actions',
          id: 'conversation-finder.selection',
          order: 20,
          label: () => tt('selection.action'),
        }, SelectionAction));

        ctx.inject(['shortcuts'], (scope) => {
          scope.effect(() => scope.shortcuts.register({
            id: 'conversation-finder.open',
            label: () => tt('shortcut.label'),
            aliases: ['find in conversation', 'search conversation'],
            // DSH 0.4's always-on code viewer reserves Mod+F for Find in file.
            defaults: {
              'desktop:macos': { code: 'KeyF', modifiers: ['primary', 'shift'] },
              'desktop:windows': { code: 'KeyF', modifiers: ['primary', 'shift'] },
              'desktop:linux': { code: 'KeyF', modifiers: ['primary', 'shift'] },
            },
            regions: ['page', 'editable'],
            modals: [],
            resolve(context) {
              const target = context === null || context === undefined ? null : context.target;
              if (target === null || target === undefined || typeof target.closest !== 'function') {
                return { status: 'pass' };
              }
              const content = target.closest('[data-conversation-content]');
              if (content === null) return { status: 'pass' };
              const sessionId = content.getAttribute('data-conversation-session');
              if (!sessionId) return { status: 'pass' };
              return {
                status: 'handled',
                run: () => finder.open(sessionId),
              };
            },
          }), 'conversation-finder: shortcut');
        });
      },
    };
  },
});

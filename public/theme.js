// Colour theme: applies the visitor's saved choice (or the operating-system
// preference) before the first paint, then wires up the theme toggle.
//
// Loaded as a small classic script from <head>, so the page never flashes the
// wrong theme. It stores one value, "light" or "dark", under the key "theme"
// in localStorage, only after the visitor presses the toggle. Nothing is sent
// anywhere. Without JavaScript the theme follows prefers-color-scheme and the
// toggle stays hidden.
(() => {
	'use strict';

	const KEY = 'theme';
	const root = document.documentElement;
	const media = window.matchMedia('(prefers-color-scheme: dark)');

	const saved = () => {
		try {
			const value = localStorage.getItem(KEY);
			return value === 'light' || value === 'dark' ? value : null;
		} catch {
			return null; // Storage can be unavailable (privacy modes, policies).
		}
	};

	// The visitor's choice on this page. It also covers the case where
	// storage is unavailable and the choice can't be saved.
	let chosen = null;

	const preferred = () => chosen ?? saved() ?? (media.matches ? 'dark' : 'light');

	const apply = (theme) => {
		root.dataset.theme = theme;
		for (const button of document.querySelectorAll('[data-theme-toggle]')) {
			button.setAttribute('aria-pressed', String(theme === 'dark'));
		}
	};

	apply(preferred());

	// Follow operating-system changes until the visitor makes a choice.
	media.addEventListener('change', () => {
		if (!(chosen ?? saved())) apply(preferred());
	});

	document.addEventListener('DOMContentLoaded', () => {
		for (const button of document.querySelectorAll('[data-theme-toggle]')) {
			button.addEventListener('click', () => {
				const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
				chosen = next;
				try {
					localStorage.setItem(KEY, next);
				} catch {
					// Not persisted; the choice still applies to this page.
				}
				apply(next);
			});
			button.hidden = false;
		}
		apply(root.dataset.theme === 'dark' ? 'dark' : 'light');
	});
})();

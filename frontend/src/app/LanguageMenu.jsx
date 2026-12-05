import { useEffect, useId, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageProvider.jsx';
import { languageFor, languages, repairMojibake } from '../i18n/messages.js';
import { Icon } from './Visuals.jsx';

const labels = { en: 'Language', 'ps-AF': 'ژبه', 'fa-AF': 'زبان' };

export function LanguageMenu() {
  const { language, setLanguage } = useLanguage();
  const selected = languageFor(language);
  const label = repairMojibake(labels[selected.code]);
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const picker = useRef(null);
  const trigger = useRef(null);
  const menu = useRef(null);

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector('[aria-checked="true"]')?.focus();

    function dismissOutside(event) {
      if (!picker.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', dismissOutside);
    return () => document.removeEventListener('pointerdown', dismissOutside);
  }, [open]);

  function closeAndFocusTrigger() {
    setOpen(false);
    trigger.current?.focus();
  }

  function handleMenuKey(event) {
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault();
      closeAndFocusTrigger();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const items = [...event.currentTarget.querySelectorAll('[role="menuitemradio"]')];
    const current = items.indexOf(document.activeElement);
    const last = items.length - 1;
    if (event.key === 'Home') items[0].focus();
    if (event.key === 'End') items[last].focus();
    if (event.key === 'ArrowDown') items[(current + 1) % items.length].focus();
    if (event.key === 'ArrowUp') items[current <= 0 ? last : current - 1].focus();
  }

  return (
    <div
      className="language-picker"
      ref={picker}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        className="language-trigger"
        type="button"
        aria-label={`${label}: ${selected.name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <ellipse cx="12" cy="12" rx="4" ry="9" />
          <path d="M3 12h18" />
        </svg>
        <bdi lang={selected.code}>{repairMojibake(selected.name)}</bdi>
        <span className="language-chevron"><Icon name="chevron" size={13} /></span>
      </button>
      {open && (
        <div className="language-menu" ref={menu} id={menuId} role="menu" aria-label={label} onKeyDown={handleMenuKey}>
          <div className="language-menu-label" aria-hidden="true">{label}</div>
          {languages.map((option) => (
            <button
              key={option.code}
              className="language-option"
              type="button"
              role="menuitemradio"
              aria-checked={option.code === language}
              tabIndex={-1}
              onClick={() => {
                setLanguage(option.code);
                closeAndFocusTrigger();
              }}
            >
              <bdi lang={option.code}>{repairMojibake(option.name)}</bdi>
              {option.code === language && (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m5 12 4 4 10-10" />
                </svg>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

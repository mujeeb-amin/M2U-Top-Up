import { useRef, useState } from 'react';
import { Icon } from './Visuals.jsx';

export function PasswordInput({ t, className = '', ...props }) {
  const [visible, setVisible] = useState(false);
  const inputRef = useRef(null);
  function toggle() {
    const input = inputRef.current;
    const start = input?.selectionStart;
    const end = input?.selectionEnd;
    setVisible((value) => !value);
    requestAnimationFrame(() => {
      if (!input) return;
      input.focus({ preventScroll: true });
      if (start !== null && end !== null) input.setSelectionRange(start, end);
    });
  }
  return (
    <span className={`password ${className}`.trim()}>
      <input {...props} ref={inputRef} type={visible ? 'text' : 'password'} />
      <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={toggle} aria-label={t(visible ? 'hidePassword' : 'showPassword')} aria-pressed={visible}>
        <Icon name={visible ? 'eyeOff' : 'eye'} />
      </button>
    </span>
  );
}

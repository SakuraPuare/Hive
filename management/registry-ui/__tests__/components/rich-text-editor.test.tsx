import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { RichTextContent } from '@/components/ui/rich-text-content';
import { sanitizeRichText, richTextToPlainText, isRichTextEmpty } from '@/lib/rich-text';

function ControlledEditor({
  initial = '',
  onSubmit,
  maxLength,
}: {
  initial?: string;
  onSubmit?: () => void;
  maxLength?: number;
}) {
  const [value, setValue] = useState(initial);
  return (
    <div>
      <RichTextEditor
        value={value}
        onChange={setValue}
        placeholder="Write something"
        ariaLabel="Body"
        onSubmit={onSubmit}
        maxLength={maxLength}
      />
      <button type="button" onClick={() => setValue('')}>
        reset
      </button>
      <output data-testid="html">{value}</output>
    </div>
  );
}

describe('rich-text helpers', () => {
  it('sanitizes to the allow-list and hardens links', () => {
    const out = sanitizeRichText(
      '<p onclick="evil()">Hi <a href="https://example.com" onclick="bad()">link</a><script>alert(1)</script></p>',
    );
    expect(out).toContain('<p>');
    expect(out).toContain('href="https://example.com"');
    expect(out).toContain('target="_blank"');
    expect(out).toContain('rel="noopener noreferrer"');
    expect(out).not.toContain('onclick');
    expect(out).not.toContain('<script');
  });

  it('drops unsafe link protocols', () => {
    const out = sanitizeRichText('<a href="javascript:alert(1)">x</a>');
    expect(out).not.toContain('javascript:');
  });

  it('extracts readable plain text and detects emptiness', () => {
    expect(richTextToPlainText('<p>Hello <strong>world</strong></p><p>Second</p>')).toBe(
      'Hello world\nSecond',
    );
    expect(richTextToPlainText('legacy plain')).toBe('legacy plain');
    expect(isRichTextEmpty('<p><br></p>')).toBe(true);
    expect(isRichTextEmpty('<p> </p>')).toBe(true);
    expect(isRichTextEmpty('<p>Hi</p>')).toBe(false);
    expect(isRichTextEmpty('')).toBe(true);
  });
});

describe('RichTextEditor', () => {
  it('renders a multiline textbox with toolbar and placeholder', () => {
    render(<ControlledEditor />);
    const editor = screen.getByRole('textbox', { name: 'Body' });
    expect(editor).toHaveAttribute('aria-multiline', 'true');
    expect(editor).toHaveAttribute('contenteditable', 'true');
    expect(screen.getByText('Write something')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'common.richText.bold' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'common.richText.link' })).toBeInTheDocument();
  });

  it('emits HTML on input', () => {
    const onChange = vi.fn();
    render(
      <RichTextEditor value="" onChange={onChange} ariaLabel="Body" />,
    );
    const editor = screen.getByRole('textbox', { name: 'Body' });
    editor.innerHTML = '<p>Hello <strong>there</strong></p>';
    fireEvent.input(editor);
    expect(onChange).toHaveBeenCalledWith('<p>Hello <strong>there</strong></p>');
  });

  it('clears the editable DOM when the controlled value is reset externally', () => {
    render(<ControlledEditor initial="<p>existing</p>" />);
    const editor = screen.getByRole('textbox', { name: 'Body' });
    expect(editor.innerHTML).toBe('<p>existing</p>');

    editor.innerHTML = '<p>edited</p>';
    fireEvent.input(editor);
    expect(screen.getByTestId('html').textContent).toBe('<p>edited</p>');

    fireEvent.click(screen.getByText('reset'));
    expect(editor.innerHTML).toBe('');
    expect(screen.getByText('Write something')).toBeInTheDocument();
  });

  it('submits on Ctrl+Enter and Meta+Enter', () => {
    const onSubmit = vi.fn();
    render(<RichTextEditor value="" onChange={() => {}} ariaLabel="Body" onSubmit={onSubmit} />);
    const editor = screen.getByRole('textbox', { name: 'Body' });
    fireEvent.keyDown(editor, { key: 'Enter', ctrlKey: true });
    fireEvent.keyDown(editor, { key: 'Enter', metaKey: true });
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it('prevents mousedown on toolbar buttons so the selection survives', () => {
    render(<ControlledEditor />);
    const bold = screen.getByRole('button', { name: 'common.richText.bold' });
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    bold.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('sanitizes pasted HTML', () => {
    const onChange = vi.fn();
    render(<RichTextEditor value="" onChange={onChange} ariaLabel="Body" />);
    const editor = screen.getByRole('textbox', { name: 'Body' });
    fireEvent.paste(editor, {
      clipboardData: {
        getData: (type: string) =>
          type === 'text/html'
            ? '<p onclick="x">Pasted<script>alert(1)</script></p>'
            : 'Pasted',
      },
    });
    expect(onChange).toHaveBeenCalled();
    const html = onChange.mock.calls.at(-1)?.[0] as string;
    expect(html).toContain('Pasted');
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('<script');
  });

  it('rejects input beyond maxLength plain-text characters', () => {
    const onChange = vi.fn();
    render(<RichTextEditor value="<p>abc</p>" onChange={onChange} ariaLabel="Body" maxLength={5} />);
    const editor = screen.getByRole('textbox', { name: 'Body' });
    editor.innerHTML = '<p>abcdef</p>';
    fireEvent.input(editor);
    expect(onChange).not.toHaveBeenCalled();
    expect(editor.innerHTML).toBe('<p>abc</p>');
  });
});

describe('RichTextContent', () => {
  it('renders legacy plain text with whitespace preserved', () => {
    const { container } = render(<RichTextContent html={'line1\nline2'} />);
    const el = container.querySelector('[data-slot="rich-text-content"]');
    expect(el?.textContent).toBe('line1\nline2');
    expect(el?.className).toContain('whitespace-pre-wrap');
  });

  it('sanitizes HTML and renders it', () => {
    const { container } = render(
      <RichTextContent html={'<p>Rich <strong>text</strong><script>alert(1)</script></p>'} />,
    );
    const el = container.querySelector('[data-slot="rich-text-content"]');
    expect(el?.querySelector('strong')?.textContent).toBe('text');
    expect(el?.querySelector('script')).toBeNull();
    expect(el?.textContent).toBe('Rich text');
  });
});

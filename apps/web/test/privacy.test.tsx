import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PrivacyBanner } from '../src/components/PrivacyBanner.tsx';

afterEach(() => {
  localStorage.clear();
  window.location.hash = '';
});

describe('bandeau de confidentialité', () => {
  it('s’affiche une fois, puis reste acquitté', () => {
    const first = render(<PrivacyBanner />);
    expect(screen.getByRole('region', { name: 'Confidentialité' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'J’ai compris' }));
    expect(screen.queryByRole('region', { name: 'Confidentialité' })).toBeNull();
    expect(localStorage.getItem('hs-privacy-ack')).toBe('1');
    first.unmount();

    render(<PrivacyBanner />);
    expect(screen.queryByRole('region', { name: 'Confidentialité' })).toBeNull();
  });

  it('« En savoir plus » ouvre l’onglet confidentialité de l’aide', () => {
    render(<PrivacyBanner />);
    fireEvent.click(screen.getByRole('button', { name: 'En savoir plus' }));
    expect(window.location.hash).toBe('#/help?tab=privacy');
  });
});

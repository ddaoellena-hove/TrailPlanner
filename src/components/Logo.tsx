import logoUrl from '@/assets/itinera.svg';

export function Logo() {
  return (
    <img
      src={logoUrl}
      alt=""
      width={24}
      height={24}
      className="shrink-0"
    />
  );
}

export function Logo() {
  return (
    <img
      src={`${import.meta.env.BASE_URL}itinera.svg`}
      alt=""
      width={24}
      height={24}
      className="shrink-0"
    />
  );
}

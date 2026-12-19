import "../styles/board-art.css";

// Keep one light field mounted behind every page, including zoom transitions.
export default function BoardArt() {
  return <div className="ambient" aria-hidden="true"><i/></div>;
}

// The page the devtools are photographed on: a small React application that mounts third-party devtools.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { createRoot } from "react-dom/client";

// The address decides what the page leaves behind for the devtools to find.
const parameters = new URLSearchParams(location.search);
if (parameters.get("client") === "webpack") window.webpackHotUpdateShop = () => {};
/** The button carries its new name once the agent says it changed it. */
const saleLabel = parameters.get("conversation") === "finished" ? "Shop the spring sale" : "Shop the sale";

/** Where the made-up project would hold a component's use, which development builds of React used to record. */
const source = (file, lineNumber) => ({ fileName: `/projects/fernhill/src/${file}`, lineNumber, columnNumber: 7 });

const plants = [
  { name: "Boston Fern", price: "$24", tint: "#8fb996" },
  { name: "Fiddle Leaf Fig", price: "$58", tint: "#5c8a64" },
  { name: "Snake Plant", price: "$32", tint: "#b7c98b" },
  { name: "Golden Pothos", price: "$18", tint: "#d5c36a" },
];

function BuyButton({ label }) {
  return (
    <button className="shop" type="button">
      {label}
    </button>
  );
}

function PlantCard({ name, price, tint }) {
  return (
    <li>
      <i style={{ background: tint }} />
      <strong>{name}</strong>
      <span>{price}</span>
    </li>
  );
}

function Shop() {
  return (
    <>
      <header>
        <strong>Fernhill</strong>
        <span>Plants</span>
        <span>Cart</span>
      </header>
      <main>
        <h1>Plants that forgive you</h1>
        <p>Hardy house plants, delivered in a pot that fits and with a card that says when to water.</p>
        <BuyButton label={saleLabel} __source={source("Shop.tsx", 31)} />
        <ul>
          {plants.map((plant) => (
            <PlantCard key={plant.name} {...plant} __source={source("PlantList.tsx", 18)} />
          ))}
        </ul>
      </main>
    </>
  );
}

createRoot(document.getElementById("shop")).render(
  <QueryClientProvider client={new QueryClient()}>
    <Shop __source={source("main.tsx", 12)} />
    <ReactQueryDevtools />
  </QueryClientProvider>,
);

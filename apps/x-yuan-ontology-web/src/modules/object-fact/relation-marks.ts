// Colored variants for the same slots as the compact list symbols.
const fill = (d: string, opacity = 1) => ({ d, fill: "currentColor", opacity });
const line = (d: string, width = 1.8) => ({ d, fill: "none", stroke: "currentColor", "stroke-width": width });
const ring = (r: number, width = 1.8) => line(`M12 ${12 - r}a${r} ${r} 0 1 1 0 ${2 * r}a${r} ${r} 0 1 1 0 ${-2 * r}`, width);
const radial = (d: string) => Array.from({ length: 8 }, (_, i) => ({ ...fill(d), transform: `rotate(${i * 45} 12 12)` }));

export const relationMarks = [
	{
		color: "#2564ea",
		paths: [fill("M1.2 12.7 22 2.1 15.4 22 10 15.1 18.9 5.7 7.3 14.1Z"), fill("m7.3 14.1 11.6-8.4-8.9 9.4-.8 5-1.9-2.4Z", 0.52)]
	},
	{
		color: "#008f9e",
		paths: [
			line("M5 19a9.5 9.5 0 1 1 14 0M10 20h4", 2.2),
			line("M5 12h1M12 5v1M18 12h1"),
			fill("M16.5 7 14 15a2.5 2.5 0 1 1-3.9-2.8Z")
		]
	},
	{ color: "#eb7626", paths: [...radial("M11 10Q6 7 10 2L14.4 2Q9.6 5 11 10"), fill("M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0")] },
	{
		color: "#4855ca",
		paths: [fill("M1 5 10 8l2 4 2-4 9-3-3 6-6 2-2 7-2-7-6-2ZM12 2l2 2-2 2-2-2Z"), fill("m5 13 4 2 2 6Zm14 0-4 2-2 6Z", 0.66)]
	},
	{
		color: "#167fc1",
		paths: [fill("M12 1.1 22 6.5 12 12 2 6.5Z", 0.65), fill("M2 8.5 11 13.5v9l-9-5Z", 0.85), fill("M22 8.5 13 13.5v9l9-5Z")]
	},
	{
		color: "#6f51cf",
		paths: [fill("M2 15h5v6H2Z", 0.6), fill("M9.5 10h5v11h-5Z", 0.8), fill("M17 6h5v15h-5Z"), line("M3 10l6-5 3 2 7-5", 2)]
	},
	{ color: "#147aa0", paths: [fill("M5 3h9l-4 7h11L6 22l3-9H3Z"), fill("M17 3h5l-4 5h-5Z", 0.6)] },
	{ color: "#0b967e", paths: [ring(9.6), ring(3.4, 2.2), ...radial("M12 4a1.4 1.4 0 1 1 0 2.8A1.4 1.4 0 1 1 12 4")] },
	{
		color: "#3168d1",
		paths: [
			line("M5 5h14v14H5ZM8 2v3m4-3v3m4-3v3M8 19v3m4-3v3m4-3v3M2 8h3m-3 4h3m-3 4h3M19 8h3m-3 4h3m-3 4h3", 2.2),
			fill("M9 9h6v6H9Z")
		]
	},
	{
		color: "#d74d61",
		paths: [fill("M12 1Q5 9 12 17 19 9 12 1"), fill("M2 6q0 11 9 12Q8 9 2 6m20 0q0 11-9 12 3-9 9-12", 0.7), line("M8 21h8")]
	},
	{
		color: "#4463d9",
		paths: [
			line("M3 19C-3 11 16-1 21 5 27 12 8 25 3 19Z"),
			fill("M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0M8 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0")
		]
	},
	{
		color: "#058b9a",
		paths: [line("M5 3v1m0 8v9M12 3v8m0 8v2M19 3v3m0 8v7"), fill("M2.5 5h5v6h-5ZM9.5 12h5v6h-5ZM16.5 7h5v6h-5Z")]
	},
	{
		color: "#e57a1b",
		paths: [
			fill("M4.7 15.6a7.3 7.3 0 1 1 14.6 0Z"),
			line("M12 2v2.8M5 4.5l1.6 2.2M19 4.5l-1.6 2.2M2 10l1.3.6M22 10l-1.3.6M2 18h20M6 21h12")
		]
	},
	{ color: "#0284bb", paths: [ring(9.7), fill("M6.8 17.2 10 10l7.2-3.2L14 14ZM11 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0")] },
	{ color: "#e86538", paths: [fill("M10 22C0 18 6 11 6 8l2 4Q12 7 11 1C21 9 23 18 14 22q3-5-2-10-5 7-2 10")] },
	{ color: "#456d9e", paths: [fill("M12 1 21 6v12l-9 5-9-5V6ZM7 12a5 5 0 1 1 10 0 5 5 0 1 1-10 0"), ring(2)] }
];

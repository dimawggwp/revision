// Local 3D renderer. Only validated numerical dimensions and text enter the scene.
function modelView(v, compact = false) {
  const frame = document.createElement("figure");
  frame.className = "model" + (compact ? " insetModel" : "");
  const labels = v.labels,
    values = v.values;
  const names = {
    box: "Размеры|Өлшемдер|Dimensions",
    vector: "Вектор|Вектор|Vector",
    bars: "Сравнение|Салыстыру|Comparison",
    steps: "Ход решения|Шешу жолы|Solution path",
  };
  frame.innerHTML = `<div class="modelBar"><b>3D &nbsp; / &nbsp; ${t(names[v.kind])}</b><button type="button" aria-label="${t("Повернуть влево|Солға|Rotate left")}">↶</button><button type="button" aria-label="${t("Повернуть вправо|Оңға|Rotate right")}">↷</button></div><canvas aria-hidden="true"></canvas><figcaption></figcaption>`;
  const caption = frame.querySelector("figcaption"),
    canvas = frame.querySelector("canvas"),
    ctx = canvas.getContext("2d");
  let yaw = -0.63,
    pitch = 0.5,
    reveal = canMove() ? 0 : 1,
    focus = 0;
  labels.forEach((label, i) => {
    const b = document.createElement("button");
    b.textContent =
      i + 1 + "  " + label + (values.length ? " · " + values[i] : "");
    b.onclick = () => {
      focus = i;
      paint();
    };
    caption.append(b);
  });
  const W = 560,
    H = compact ? 246 : 266;
  canvas.width = W * 2;
  canvas.height = H * 2;
  if (!ctx) return frame;
  ctx.scale(2, 2);
  function paint() {
    const ca = Math.cos(yaw),
      sa = Math.sin(yaw),
      cp = Math.cos(pitch),
      sp = Math.sin(pitch);
    const scale = compact ? 80 : 86;
    function p([x, y, z]) {
      let u = x * ca - z * sa,
        w = x * sa + z * ca,
        depth = w * cp + y * sp;
      const f = (scale * 8) / (8 - depth);
      return [W / 2 + u * f, H / 2 + (w * sp - y * cp) * f, depth];
    }
    ctx.clearRect(0, 0, W, H);
    function line(pts, color, width = 1) {
      ctx.beginPath();
      pts
        .map(p)
        .forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    }
    const faces = [],
      tags = [];
    function cube(x, y, z, a, b, d, accent, num) {
      const vs = Array.from({ length: 8 }, (_, k) =>
        p([
          x + (k & 1 ? a : -a) / 2,
          y + (k & 2 ? b : -b) / 2,
          z + (k & 4 ? d : -d) / 2,
        ]),
      );
      [
        [0, 1, 3, 2],
        [4, 5, 7, 6],
        [1, 3, 7, 5],
        [0, 2, 6, 4],
        [2, 3, 7, 6],
        [0, 1, 5, 4],
      ].forEach((keys, i) => {
        const pts = keys.map((k) => vs[k]);
        faces.push({
          pts,
          z: pts.reduce((s, v) => s + v[2], 0) / 4,
          color: (accent
            ? ["#df311c", "#ff4328", "#ae2117", "#ab2417", "#ff7550", "#882116"]
            : [
                "#e7decb",
                "#f8edd4",
                "#b3a993",
                "#c9bea8",
                "#fff9ee",
                "#958973",
              ])[i],
        });
      });
      if (num) tags.push([x, y + b / 2 + 0.18, z, num]);
    }
    for (let i = -6; i <= 6; i++) {
      const q = i * 0.45;
      line(
        [
          [-3, -0.78, q],
          [3, -0.78, q],
        ],
        "#ffffff21",
      );
      line(
        [
          [q, -0.78, -3],
          [q, -0.78, 3],
        ],
        "#ffffff21",
      );
    }
    const n = labels.length,
      m = Math.max(1e-12, ...values.map(Math.abs));
    if (v.kind === "box") {
      const [a, b, d] = values.map((x) => (1.72 * x) / m);

      const h = d * reveal;
      cube(0, (h - d) / 2, 0, a, h, b, true);
      tags.push(
        [a * 0.18, -d / 2, b / 2 + 0.23, 1],
        [-a / 2 - 0.27, -d / 2, 0, 2],
        [a / 2 + 0.24, 0, b / 2, 3],
      );
    } else if (v.kind === "vector") {
      const [x, z, y] = values.map((x) => ((1.3 * x) / m) * reveal),
        zero = [0, 0, 0];
      const axes = [
        [1.48, 0, 0],
        [0, 0, 1.48],
        [0, 1.2, 0],
      ];
      axes.forEach((q, i) => {
        line([q.map((x) => -x), q], i === focus ? "#fff9ee" : "#bdb3a2", 2);
        tags.push([...q, i + 1]);
      });
      const tip = [x, y, z];
      ctx.setLineDash([5, 4]);
      line([zero, [x, 0, 0], [x, 0, z], tip], "#eee4d5", 2);
      ctx.setLineDash([]);
      line([zero, tip], "#ff4126", 5);
      const [tx, ty] = p(tip),
        [ox, oy] = p(zero),
        angle = Math.atan2(ty - oy, tx - ox);
      ctx.fillStyle = "#ff4126";
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      for (const side of [-0.45, 0.45])
        ctx.lineTo(
          tx - 18 * Math.cos(angle + side),
          ty - 18 * Math.sin(angle + side),
        );
      ctx.fill();
    } else {
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * Math.min(1.38, 4.2 / n),
          h =
            (v.kind === "steps"
              ? 0.36 + 1.22 * (i / (n - 1))
              : (1.68 * values[i]) / m) *
            Math.min(1, Math.max(0.01, reveal * 1.42 - i * 0.1));
        cube(
          x,
          -0.78 + h / 2,
          0,
          Math.min(1, 3.45 / n),
          h,
          0.74,
          i === focus,
          i + 1,
        );
      }
    }
    faces
      .sort((a, b) => a.z - b.z)
      .forEach((f) => {
        ctx.beginPath();
        f.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.fillStyle = f.color;
        ctx.fill();
        ctx.strokeStyle = "#11110f";
        ctx.lineWidth = 2;
        ctx.stroke();
      });
    tags.forEach(([x, y, z, num]) => {
      const [u, w] = p([x, y, z]),
        top = Math.max(15, Math.min(H - 15, w));
      ctx.fillStyle = num === focus + 1 ? "#ff4126" : "#171614";
      ctx.beginPath();
      ctx.arc(u, top, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#fff6e4";
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = "#fff9ee";
      ctx.font = "bold 16px M, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(num, u, top + 5);
    });
    [...caption.children].forEach((b, i) =>
      b.setAttribute("aria-pressed", i === focus),
    );
  }
  const btns = frame.querySelectorAll(".modelBar button");
  btns.forEach(
    (b, i) =>
      (b.onclick = () => {
        yaw += (i ? 1 : -1) * 0.38;
        paint();
      }),
  );
  let pointer;
  canvas.onpointerdown = (e) => {
    pointer = e.pointerId;
    canvas.setPointerCapture(pointer);
  };
  canvas.onlostpointercapture = () => (pointer = null);
  canvas.onpointermove = (e) => {
    if (pointer !== e.pointerId) return;
    yaw += e.movementX * 0.012;
    pitch = Math.min(1.24, Math.max(-0.7, pitch + e.movementY * 0.01));
    paint();
  };
  const start = performance.now();
  const run = (time) => {
    reveal = canMove()
      ? 1 - (1 - Math.min(1, Math.max(0, (time - start) / 650))) ** 3
      : 1;
    paint();
    if (reveal < 1 && frame.isConnected) requestAnimationFrame(run);
  };
  paint();
  requestAnimationFrame(run);
  return frame;
}
function syncFigure() {
  const articles = main.querySelectorAll(".lesson .step");
  if (tutorBox) tutorBox.section = deskStep - 1;
  if (
    course.figure &&
    articles.length >= 2 &&
    !articles[1].querySelector(".model")
  )
    articles[1].append(modelView(course.figure));
}

import * as THREE from "three";
import { GhostDemo } from "./scene/GhostDemo";

/**
 * The tutorial demo's mouse (owner, Dec 2026: "show the cursor and the clicking in the tutorial
 * animations"): an arrow on the screen where the ghost's mouse points, moving as a player's hand
 * would to move the paddle that way, with a ring for each click and DOUBLE-CLICK spelled out at
 * the serve's toss. It reads the ghost each frame and draws nothing of its own in 3D.
 */
export class DemoCursor {
    readonly Root = document.createElement("div");
    private readonly Rings: HTMLElement[] = [];
    private readonly Label = document.createElement("div");

    constructor(private readonly Ghost: GhostDemo, private readonly Camera: THREE.Camera, private readonly Stage: HTMLElement) {
        this.Root.className = "demo-cursor";
        this.Root.setAttribute("aria-hidden", "true");
        this.Root.innerHTML = `<svg viewBox="0 0 24 24" width="30" height="30" class="demo-arrow">`
            + `<path d="M3 2 L3 19 L7.6 14.8 L10.6 21.6 L13.6 20.3 L10.7 13.6 L17 13.4 Z" /></svg>`;
        for (let Each = 0; Each < 2; Each++) {
            const Ring = document.createElement("div");
            Ring.className = "demo-ring";
            this.Rings.push(Ring);
            this.Root.append(Ring);
        }
        this.Label.className = "demo-label";
        this.Label.textContent = "DOUBLE-CLICK";
        this.Root.append(this.Label);
        this.Root.hidden = true;
    }

    /** Once a frame, after the camera is posed: the arrow follows the ghost's mouse, or hides. */
    Update(): void {
        const At = this.Ghost.CursorAt();
        if (At === null) { this.Root.hidden = true; return; }
        const Screen = new THREE.Vector3(At.X, At.Y, At.Z).project(this.Camera);
        const Box = this.Stage.getBoundingClientRect();
        this.Root.hidden = false;
        this.Root.style.transform = `translate(${Box.left + (Screen.x + 1) / 2 * Box.width}px, ${Box.top + (1 - Screen.y) / 2 * Box.height}px)`;
        const Ages = this.Ghost.RecentClicks(), Lasts = GhostDemo.ClickLasts();
        this.Rings.forEach((Ring, Index) => {
            const Age = Ages[Index];
            Ring.hidden = Age === undefined;
            if (Age === undefined) return;
            const Grown = Age / Lasts;
            Ring.style.opacity = String(1 - Grown);
            Ring.style.transform = `translate(-50%, -50%) scale(${0.4 + 1.6 * Grown})`;
        });
        this.Label.hidden = Ages.length === 0;
        this.Root.classList.toggle("pressing", Ages.some(Age => Age < 0.08));
    }
}

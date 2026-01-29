import * as Main from "resource:///org/gnome/shell/ui/main.js";

import { Extension } from "resource:///org/gnome/shell/extensions/extension.js";

export default class PanelSpacingExtension extends Extension {
	enable() {
		this.actorAddedIDs = {
			left: null,
			center: null,
			right: null,
		};
		this.hpaddingChangedIDs = {
			left: null,
			center: null,
			right: null,
		};
		this.styleLines = {
			left: null,
			center: null,
			right: null,
		};
		this.paddings = {
			left: null,
			center: null,
			right: null,
		};
		this.settings = this.getSettings();

		this.applyStyles();

		/* whenever the settings get changed, re-layout everything. */
		this.hpaddingChangedIDs.left = this.settings.connect(
			"changed::hpadding-left",
			() => {
				this.removeStyles("left");
				this.applyStyles("left");
			},
		);
		this.hpaddingChangedIDs.center = this.settings.connect(
			"changed::hpadding-center",
			() => {
				this.removeStyles("center");
				this.applyStyles("center");
			},
		);
		this.hpaddingChangedIDs.right = this.settings.connect(
			"changed::hpadding-right",
			() => {
				this.removeStyles("right");
				this.applyStyles("right");
			},
		);
	}

	disable() {
		/*
		 * This extension requires unlock-dialog session-mode because its functionality
		 * is useful in lockscreen as well. The rationale is well explained in
		 * https://gitlab.com/p91paul/status-area-horizontal-spacing-gnome-shell-extension/-/merge_requests/5
		 * Preventing disabling when locking also works around a gnome shell crash.
		 */
		this.removeStyles();
		if (this.hpaddingChangedIDs.left) {
			this.settings.disconnect(this.hpaddingChangedIDs.left);
		}
		if (this.hpaddingChangedIDs.center) {
			this.settings.disconnect(this.hpaddingChangedIDs.center);
		}
		if (this.hpaddingChangedIDs.right) {
			this.settings.disconnect(this.hpaddingChangedIDs.right);
		}
		this.settings = null;
	}

	/* Note: the gnome-shell class always overrides any you add in the extension.
	 * So doing add_style_class(my_style_with_less_hpadding) doesn't work.
	 * However set_style sets the inline style and that works.
	 */
	_refreshActor(actor) {
		// thanks to https://github.com/home-sweet-gnome/dash-to-panel/commit/d372e6abd393b8f1c0e791b043dc2283b41d3ffb
		let oldClass = actor.get_style_class_name();
		actor.set_style_class_name(
			"dummy-class-unlikely-to-exist-status-area-horizontal-spacing",
		);
		actor.set_style_class_name(oldClass);
	}

	overrideStyle(actor, secondTime, section) {
		// it could be that the first child has the right style class name.
		if (
			!actor.has_style_class_name ||
			!actor.has_style_class_name("panel-button")
		) {
			if (secondTime) {
				// if we've already recursed once, then give up (we will only look
				// one level down to find the 'panel-button' actor).
				return;
			}
			let child = actor.get_children();
			if (child.length) {
				this.overrideStyle(child[0], true, section);
			}
			return;
		}

		if (actor._original_inline_style_ === undefined) {
			actor._original_inline_style_ = actor.get_style();
		}
		actor.set_style(
			this.styleLines[section] + "; " + (actor._original_inline_style_ || ""),
		);
		/* listen for the style being set externally so we can re-apply our style */
		// TODO: somehow throttle the number of calls to this - add a timeout with
		// a flag?
		if (!actor._statusAreaHorizontalSpacingSignalID) {
			actor._statusAreaHorizontalSpacingSignalID = actor.connect(
				"style-changed",
				() => {
					let currStyle = actor.get_style();
					if (currStyle && !currStyle.match(this.styleLines[section])) {
						// re-save the style (if it has in fact changed)
						actor._original_inline_style_ = currStyle;
						// have to do this or else the overrideStyle call will trigger
						// another call of this, firing an endless series of these signals.
						// TODO: a ._style_pending which prevents it rather than disconnect/connect?
						actor.disconnect(actor._statusAreaHorizontalSpacingSignalID);
						delete actor._statusAreaHorizontalSpacingSignalID;
						this.overrideStyle(actor, false, section);
					}
				},
			);
		}
		this._refreshActor(actor);
	}

	// see the note in overrideStyle about us having to recurse down to the first
	// child of `actor` in order to find the container with style class name
	// 'panel-button' (applying our style to the parent container won't work).
	restoreOriginalStyle(actor, secondTime) {
		if (
			!actor.has_style_class_name ||
			!actor.has_style_class_name("panel-button")
		) {
			if (secondTime) {
				// if we've already recursed once, then give up (we will only look
				// one level down to find the 'panel-button' actor).
				return;
			}
			let child = actor.get_children();
			if (child.length) {
				this.restoreOriginalStyle(child[0], true);
			}
			return;
		}
		if (actor._statusAreaHorizontalSpacingSignalID) {
			actor.disconnect(actor._statusAreaHorizontalSpacingSignalID);
			delete actor._statusAreaHorizontalSpacingSignalID;
		}
		if (actor._original_inline_style_ !== undefined) {
			actor.set_style(actor._original_inline_style_);
			delete actor._original_inline_style_;
		}
		this._refreshActor(actor);
	}

	/* Apply hpadding style to all existing actors & listen for more */
	applyStyles(section) {
		const sections = section ? [section] : ["left", "center", "right"];

		sections.forEach((sec) => {
			const settingKey = `hpadding-${sec}`;
			this.paddings[sec] = this.settings.get_int(settingKey);
			this.styleLines[sec] = "-natural-hpadding: %dpx".format(
				this.paddings[sec],
			);
			// if you set it below 6 and it looks funny, that's your fault!
			if (this.paddings[sec] < 6) {
				this.styleLines[sec] += "; -minimum-hpadding: %dpx".format(
					this.paddings[sec],
				);
			}

			const boxName = `_${sec}Box`;
			const box = Main.panel[boxName];

			/* set style for everything in the box */
			let children = box.get_children();
			for (let i = 0; i < children.length; ++i) {
				this.overrideStyle(children[i], false, sec);
			}

			/* connect signal */
			this.actorAddedIDs[sec] = box.connect(
				"child-added",
				(container, actor) => {
					this.overrideStyle(actor, false, sec);
				},
			);
		});
	}

	/* Remove hpadding style from all existing actors & stop listening for more */
	removeStyles(section) {
		const sections = section ? [section] : ["left", "center", "right"];

		sections.forEach((sec) => {
			/* disconnect signal */
			if (this.actorAddedIDs[sec]) {
				const boxName = `_${sec}Box`;
				const box = Main.panel[boxName];
				box.disconnect(this.actorAddedIDs[sec]);
				this.actorAddedIDs[sec] = null;
			}

			/* remove style class name. */
			const boxName = `_${sec}Box`;
			const box = Main.panel[boxName];
			let children = box.get_children();
			for (let i = 0; i < children.length; ++i) {
				this.restoreOriginalStyle(children[i]);
			}
		});
	}
}

<?php

declare(strict_types=1);

namespace App\Models;

/**
 * Who decided what, and why. Rows are only ever added.
 *
 * @property string $id
 * @property ?string $admin_id
 * @property string $action
 * @property string $target_type
 * @property string $target_id
 * @property string $note
 */
class ModerationAction extends Model {}

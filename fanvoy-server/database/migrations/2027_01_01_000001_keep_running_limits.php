<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Limits that were still running when someone deleted the account. See App\Domain\Accounts\KeptLimits. */
    public function up(): void
    {
        Schema::create('kept_limits', function (Blueprint $table) {
            $table->id();
            $table->string('fingerprint', 64)->index();
            $table->string('kind', 30);
            $table->jsonb('data');
            $table->timestampTz('ends_at', 3)->index();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('kept_limits');
    }
};

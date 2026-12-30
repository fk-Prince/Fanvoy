<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // So that deleting an account does not end a suspension. See App\Domain\Accounts\SuspensionFingerprints.
        Schema::create('suspension_fingerprints', function (Blueprint $table) {
            // HMAC of an address or of an id at Google or Apple. The value itself is stored nowhere.
            $table->string('fingerprint', 64)->primary();
            // The made-up name that reports and the log use for this deleted person.
            $table->string('person', 60)->index();
            $table->timestampTz('suspended_at', 3);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('suspension_fingerprints');
    }
};

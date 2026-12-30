<?php

declare(strict_types=1);

namespace Tests\Feature\Foundation;

use App\Support\MediaFiles;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** The cleanup once ran on the real photos from a test that had forgotten `Storage::fake`. */
class TestStorageTest extends TestCase
{
    public function test_no_test_uses_the_real_photos_or_those_of_a_test_on_another_database(): void
    {
        foreach (['local', 'supabase'] as $disk) {
            $folder = str_replace('\\', '/', Storage::disk($disk)->path(''));
            $this->assertStringContainsString('/framework/testing/disks/', $folder);
            $this->assertStringContainsString(DB::connection()->getDatabaseName(), $folder);
            $this->assertStringNotContainsString('app/private', $folder);
        }
        $this->assertFalse(MediaFiles::isOn(), 'Tests must not use the Supabase keys in .env.');
    }
}

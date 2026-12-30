<?php

declare(strict_types=1);

/** Only the app's API. The admin API is called by the website's server and never by a browser. The rest is the framework's default. */
return ['paths' => ['api/v1/*']];

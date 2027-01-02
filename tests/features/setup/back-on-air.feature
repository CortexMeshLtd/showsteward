Feature: Back on air after a restore

  @screen @84a/restored-page @84a/sign-in-list @setup/sign-in-opens-its-page @setup/restored-obs-checked @setup/put-back-in-obs
  Scenario: Home walks me through what is left
    Given I restored the backup "Old PC", with:
      | what          | is                          |
      | Made          | 22 December 2026, 23:14     |
      | Made on       | another PC                  |
      | Channel       | comedymonkey                |
      | Signed in to  | Ko-fi, Discord, Twitch      |
      | Layout groups | Default, Building           |
    And OBS is connected
    And 2 of ShowSteward's sources are missing from OBS
    When I open the dashboard
    Then the page says:
      | words                                                                                       |
      | Back on air                                                                                 |
      | Restored the backup from 22 December 2026, 23:14 (comedymonkey), made on another PC.         |
      | Sign in again                                                                               |
      | OBS                                                                                         |
      | What else needs a look                                                                      |
    And the list "Sign in again" has:
      | service |
      | Twitch  |
      | Ko-fi   |
      | Discord |
    When I press "Sign in" on "Discord"
    Then the Studio opens
    And the Discord page opens
    When I open the dashboard
    And I press "Next: OBS" on "Back on air"
    Then the page says:
      | words            |
      | Connected to OBS |
      | Checked just now |
    And the list "OBS" has every layout of the groups "Default" and "Building"
    When I press "Put back the 2 missing"
    Then ShowSteward is asked to "Put back in OBS", with only those 2 sources

  @screen @setup/nothing-to-sign-in-to @setup/obs-not-open-after-restore
  Scenario: The backup used no services, and OBS isn't open yet
    Given I restored the backup "Old PC"
    And OBS is closed
    When I open the dashboard
    And I open "Sign in again"
    Then the page says "The backup used no services that need signing in again."
    When I press "Next: OBS"
    Then the page says "OBS isn't connected"

  @core @setup/sign-in-ticks-itself @setup/done-and-later-are-kept @setup/back-on-air-stays-until-closed
  Scenario: Each service ticks itself wherever I sign in, and what I say about it is kept
    Given I restored the backup "Old PC", with:
      | what         | is                             |
      | Signed in to | Twitch, Ko-fi, Discord, Tiltify |
    When I sign in to Twitch as "comedymonkey"
    And I connect Ko-fi
    Then "Back on air" has:
      | service | is    |
      | Twitch  | Done  |
      | Ko-fi   | Done  |
      | Tiltify | to do |
      | Discord | to do |
    When I press "Done" on "Discord"
    And I press "Later" on "Tiltify"
    And ShowSteward restarts
    Then "Back on air" has:
      | service | is    |
      | Twitch  | Done  |
      | Ko-fi   | Done  |
      | Tiltify | Later |
      | Discord | Done  |

  @screen @setup/what-else-needs-a-look @setup/back-on-air-done @setup/close-back-on-air
  Scenario: What else needs a look, until I close it
    Given I restored the backup "Old PC", with:
      | what                | is                                                   |
      | Whole copies        | every day at 04:00                                   |
      | Rule "Tell Discord" | Someone follows: Send a web request to https://board.example, with the key "k-123", then Run a program |
      | AI assistants       | on, with a key                                       |
      | My own HTML         | for Goal bar                                         |
      | Music folder        | D:\Music, which isn't on this PC                     |
      | Decks               | a Stream Deck, paired                                |
    And only "What else needs a look" is still to do on "Back on air"
    When I open the dashboard
    Then the page says:
      | words                                                                                                               |
      | Whole copies to a folder are off on this PC.                                                                        |
      | Type the key in the web request again in "Tell Discord". A backup never holds it.                                   |
      | 2 steps that run a program, send a web request, post to Discord or act in your home wait for you to look at them.   |
      | AI assistants are switched off. Make a new key for each one you use.                                                |
      | Your own HTML for 1 widget or alert waits for you to look at it. The built-in one is used until then.               |
      | 1 music folder isn't on this computer. Find it in Music, Settings, Sources.                                         |
      | Decks and remote controls need pairing again.                                                                       |
    When I press "Done"
    Then the page says "You're back on air"
    When I press "Close"
    And I close the dashboard
    And I open the dashboard
    Then the page has no "Back on air"

  @screen @84a/undo-in-general @setup/undo-restore-asks-first
  Scenario: I undo the restore from the Studio, after I closed Back on air
    Given I restored the backup "Old PC"
    And I pressed "Close" on "Back on air"
    When I open the Backups and moving page
    And I open "Restore a whole backup"
    Then the page says "Undo the last restore"
    When I press "Undo the restore"
    Then I am asked "Undo the restore?"
    And ShowSteward isn't asked to do anything

  @screen @setup/undone-restore-says-so
  Scenario: Back on air says it was undone
    Given I restored the backup "Old PC"
    And I undid the restore
    When I open the dashboard
    Then the page says "Everything is back as it was before the restore."
    And the page has no "Undo the restore"

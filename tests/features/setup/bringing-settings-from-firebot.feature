Feature: Bringing my settings from Firebot

  @screen @9i/from-firebot-first-screen @setup/only-these-are-read @9i/firebot-closed @setup/firebot-opens-by-itself @setup/without-firebot-open
  Scenario: I choose what to read, with Firebot closed and then open
    Given Firebot isn't open, and it has saved "Cosy.firebotsetup" and "quotes.csv"
    And I am on the Backups and moving page
    When I press "Start" on "From Firebot"
    Then the Studio says:
      | words                                                                                                                                        |
      | Studio · Backups and moving · From Firebot                                                                                                   |
      | What should come across from Firebot?                                                                                                        |
      | Firebot's own folders, your Twitch sign-in and any tokens or keys are never read. Firebot itself is not changed, and you can keep using it.  |
    And "What to read" is chosen
    And I can't press "Read them", as "Open Firebot, or choose what to do about quotes and viewer points."
    When I press "Choose file…" on "Commands, timed messages, counters, viewer point settings and alerts"
    And I choose the file "Cosy.firebotsetup"
    Then the page says "Open Firebot to bring quotes and viewer points"
    And I can't press "Read them"
    When I press "Choose the file" on "Quotes from Firebot's CSV file"
    And I choose the file "quotes.csv"
    And I press "Leave them out" on "Leave viewer points out"
    Then I can press "Read them"
    When I choose "From Firebot" for "Where quotes come from"
    And Firebot opens
    Then the page says "Firebot is open on this PC"
    And I can press "Read them"

  @screen @9i/firebot-backup-by-mistake @setup/setup-file-shows-when-made @setup/read-them-says-what-it-waits-for
  Scenario: I choose a Firebot backup by mistake, then the right file, then too little
    Given Firebot is open
    And I have the file "Cosy.firebotsetup", with:
      | what | is          |
      | Made | today 18:02 |
      | Size | 48 kB       |
    And I have the file "firebot-backup-2026-12-01.zip", with:
      | what   | is               |
      | Really | a Firebot backup |
    When I come to "What to read" for Firebot
    Then I can't press "Read them", as "Choose your Setup file first, or untick it."
    When I press "Choose file…"
    And I choose the file "firebot-backup-2026-12-01.zip"
    And I press "Read them"
    Then the page says:
      | words                                              |
      | This isn't a Firebot Setup file                    |
      | firebot-backup-2026-12-01.zip                      |
      | File › Firebot Setups › Create Firebot Setup       |
    When I press "Choose another file"
    And I choose the file "Cosy.firebotsetup"
    Then "Cosy.firebotsetup" says "Made today at 18:02 · 48 kB"
    When I choose "From a CSV file" for "Where quotes come from"
    Then I can't press "Read them", as "Choose the quotes file first, or untick quotes."
    When I untick everything on the page
    Then I can't press "Read them", as "Tick something to read."

  @screen @setup/roles-counted-in-the-file
  Scenario Outline: The page says how many roles are in the file
    Given Firebot is open
    And I have the file "Cosy.firebotsetup", with:
      | what  | is      |
      | Roles | <roles> |
    And I have come to "What to read" for Firebot
    When I press "Choose file…"
    And I choose the file "Cosy.firebotsetup"
    Then "Your viewer roles" says "<words>"

    Examples:
      | roles             | words                                    |
      | none              | No roles of your own in this Setup file. |
      | Regulars          | 1 role ready                             |
      | Regulars, Artists | 2 roles ready                            |

  @core @setup/firebot-files-that-cant-be-read
  Scenario Outline: A file that can't be used says why, and nothing is read
    Given I have the file "Mine", with:
      | what   | is       |
      | Really | <really> |
    When I bring the file "Mine" across from Firebot
    Then nothing is read, as "<why>"
    And everything of mine is as it was

    Examples:
      | really                              | why                                     |
      | a Setup file that is cut short      | This file couldn't be opened            |
      | a Setup file from a newer Firebot   | This Setup file is from a newer Firebot |
      | a Setup file with nothing in it     | There is nothing to bring across        |
      | a CSV file that Firebot didn't make | This isn't Firebot's quotes file        |

  @screen @9i/firebot-check-step @setup/what-needs-me-comes-first @setup/filter-the-check @setup/filter-the-check-off @setup/save-the-list-before
  Scenario: Everything is listed before anything comes in, and what needs me comes first
    Given Firebot has 39 commands, and of these:
      | how many | come across            |
      | 9        | not at all             |
      | 8        | with a change          |
      | 2        | with a name I use      |
      | 20       | as they are            |
    When I come to "Here is what comes across" for Firebot
    Then I can choose what to show:
      | tab              |
      | Commands 39      |
      | Timed messages 1 |
      | Counters 1       |
      | Quotes 1         |
      | Viewer points    |
      | Roles 1          |
    And the commands are listed as:
      | group             | shown                           |
      | Can't come across | its first few, with "Show them" |
      | With a change     | its first few, with "Show them" |
      | Names to choose   | on one line                     |
      | As they are       | on one line, with "Show them"   |
    And the page has one scroll bar
    When I press "9 can't"
    Then 9 commands are listed
    When I press "9 can't"
    Then 39 commands are listed
    When I press "Save the list"
    And I save it in the folder "Documents" as "From Firebot.txt"
    Then I am told "Saved From Firebot.txt"
    And the file "From Firebot.txt" has every line of the page, with the reasons
    And everything of mine is as it was

  @core @setup/what-happens-to-each-command @setup/firebot-quote-command-left-out
  Scenario Outline: What each kind of command becomes
    Given Firebot has:
      | what    | name   | is   |
      | command | <name> | <is> |
    When ShowSteward reads Firebot
    Then the check says "<says>" for "<name>"

    Examples:
      | name       | is                                               | says                                                                                                                         |
      | !tts       | reads out what was typed                         | It gets a Read aloud step in your default voice. Firebot's own voice settings don't come across.                             |
      | !news      | replies "Hello", and posts to Discord            | The chat reply comes across. Posting to Discord isn't something ShowSteward does, so that part is left out.                  |
      | !long      | replies with 600 letters                         | Twitch allows 500 characters in one message, so it is sent as 2 messages.                                                    |
      | !endless   | replies with more than ShowSteward sends at once | Can't come across                                                                                                            |
      | !followage | one of Firebot's own                             | It's one of Firebot's own commands.                                                                                          |
      | !quote     | replies "Hello"                                  | !quote is already used by the quote book, so it is left out.                                                                 |

  @core @setup/never-opened-to-more-people @setup/command-without-its-role
  Scenario Outline: A command is never opened to more people than in Firebot
    Given Firebot has:
      | what    | name     | is          |
      | role    | Regulars | Kettle_Kat  |
      | command | !hug     | <for>       |
    When I bring everything across from Firebot, with:
      | name  | choice         |
      | Roles | Leave them out |
    Then the check says "<says>" for "!hug"
    And "!hug" can be used by "<who>"

    Examples:
      | for                                   | says                                                                   | who                       |
      | for everyone                          | As it is                                                               | everyone                  |
      | for subscribers of any tier           | As it is                                                               | subs and above            |
      | for mods and subscribers, both needed | As it is                                                               | mods                      |
      | for everyone, only while I am live    | As it is                                                               | everyone, only while live |
      | for subscribers at tier 3 only        | It goes to Mods, the nearest stricter level, so no one new can use it. | mods                      |
      | for the role "Regulars"               | It goes to Mods, the nearest stricter level, so no one new can use it. | mods                      |
      | for one viewer by name                | It has a limit ShowSteward doesn't have                                | nobody, as it isn't here  |
      | for everyone except mods              | It has a limit ShowSteward doesn't have                                | nobody, as it isn't here  |

  @by-hand @to-build @9i/real-firebot-matches
  Scenario: My real Firebot comes across as it was
    Given my own Firebot is open
    And I made a Setup file from it
    When I bring everything across from Firebot
    Then my commands, timed messages, counters, numbered quotes and each viewer's points match Firebot
    And only what the check said would change is different

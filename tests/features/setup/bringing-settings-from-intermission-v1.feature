Feature: Bringing my settings from Intermission V1

  @screen @9i/found-intermission @setup/v1-never-read @9i/v1-check-step @setup/v1-commands-listed @setup/v1-alerts-one-row
  Scenario: ShowSteward finds V1 by itself, and shows what comes across
    Given Intermission V1 has:
      | what    | name    | is               |
      | command | !party  | a video, on      |
      | command | !rip    | a video, off     |
      | command | 18 more | a video each, on |
    And Intermission V1 is on this PC
    And I am on the Backups and moving page
    When I press "Start" on "From Intermission V1"
    Then the page says:
      | words                                  |
      | Found on this PC                       |
      | The program holds your 20 command videos |
      | V1 is not changed or removed.          |
    And the page says where V1's settings and V1's program are
    And these are ticked:
      | name                                    |
      | Commands, with their videos             |
      | Alerts, as a theme called Intermission  |
      | Reminder and Ko-fi message              |
      | Where V1's pages sat in OBS             |
    And these are never read:
      | what                          |
      | Your Twitch sign-in           |
      | Your Twitch app ID and secret |
      | Ko-fi and Epidemic Sound keys |
      | V1's whoosh and music         |
      | The rest of OBS               |
    When I press "Read them"
    Then the page says:
      | words                   |
      | Theme: Intermission     |
      | Layouts for your scenes |
      | Commands wait for alerts |
    And I can choose what to show:
      | tab               |
      | Commands 20       |
      | Timed messages 2  |
      | Alerts 10         |
    And each of the first 4 commands says what its video is and how long it lasts
    And "!rip" says "Off, with its video"
    And the page says "all as they are, all on"
    When I choose "Alerts 10"
    Then the page says:
      | words                                                  |
      | 10 alerts                                              |
      | Follows, subs, resubs, gifts, cheers, raids and Ko-fi  |

  @screen @9i/v1-names-and-theme @setup/v1-theme-name-taken @setup/v1-copied-from @setup/v1-try-stays-here
  Scenario: V1's alerts come in a theme of their own
    Given I have the theme "Party"
    When I come to the alerts for Intermission V1
    Then the page says:
      | words                                      |
      | Your alerts, in a theme called Intermission |
      | Intermission · Follow                      |
    And the page says "V1's whoosh isn't used: ShowSteward's own sounds play."
    And "Copied from" is set to "Marquee: pink and blue, like V1"
    When I press "Try" on "Follow"
    Then the alert "Follow" plays on the page, and I hear nothing
    And the page says "Nothing goes to OBS or Twitch, and no sound plays here."
    When I press "Close"
    And I choose "Neon" for "Copied from"
    Then each alert has the animation and the sound it has in "Neon"
    When I type "Party" in "Name of the theme"
    Then the page says "You have a theme called Party already. Choose another name."
    And I can't press "Continue"

  @screen @setup/v1-is-in @setup/v1-theme-in-use @setup/hiding-warns-while-live @setup/v1-sources-reminder @setup/v1-hidden-says-so
  Scenario: The end says what came from V1, and what is left to do
    Given I am live
    And V1's pages are in 4 scenes in OBS
    And I have come to "Where V1's pages were" for Intermission V1
    When I press "Bring it all across"
    Then the page says:
      | words                                                   |
      | Your Intermission V1 set-up is in                       |
      | 19 commands                                             |
      | 20 videos copied                                        |
      | 2 timed messages                                        |
      | Theme: Intermission                                     |
      | Layouts for 4 scenes                                    |
      | A backup was taken first: Backups and moving › Backups. |
      | Not in use yet                                          |
      | You are live                                            |
    And the page says "Switching to Intermission and hiding V1's sources change what viewers see straight away."
    When I press "Switch to Intermission"
    Then the page says "In use"
    When I press "Not now"
    And I open the Backups and moving page
    Then the page says "V1's sources still show in OBS"
    And I can press "Hide these 11 in OBS"
    When I press "See what came across" on "Last time"
    And I press "Hide these 11 in OBS"
    Then the page says "Hidden in OBS"
    And all 11 of V1's sources are hidden in OBS, and none is deleted

  @core @9i/v1-brought-across @setup/switch-to-intermission @setup/v1-command-plays-its-video @setup/v1-command-waits-for-the-alert
  Scenario: Everything from V1 works here
    Given the theme "Marquee" is on stream
    And Intermission V1 has:
      | what          | name          | is               |
      | command       | !party        | a video, on      |
      | command       | !rip          | a video, off     |
      | command       | 18 more       | a video each, on |
      | alert         | Follow        | on               |
      | timed message | Reminder      | every 30 minutes |
      | timed message | Ko-fi message | every 60 minutes |
    When I bring everything across from Intermission V1
    Then what is here is:
      | what          | name          | is                  |
      | command       | !party        | with its video, on  |
      | command       | !rip          | with its video, off |
      | command       | 17 more       | with its video, on  |
      | timed message | Reminder      | every 30 minutes    |
      | timed message | Ko-fi message | every 60 minutes    |
      | theme         | Intermission  | not on stream       |
    And ShowSteward's own "!clip" is on
    When I press "Switch to Intermission"
    Then the theme "Intermission" is on stream
    When Kettle_Kat follows me
    Then Kettle_Kat's follow alert plays
    And the animation "Intermission · Follow" plays
    When Kettle_Kat says "!party" in chat
    Then V1's video for "!party" doesn't play yet
    When Kettle_Kat's follow alert finishes
    Then V1's video for "!party" plays along the bottom, with its own sound

  @core @setup/v1-keys-never-come-out
  Scenario Outline: V1's keys never leave its file
    Given the settings of Intermission V1 hold the key "<key>" for "<service>"
    When I bring everything across from Intermission V1
    Then "<key>" is in none of ShowSteward's files
    And the check has no "<key>"

    Examples:
      | service        | key       |
      | Twitch         | tw-secret |
      | Ko-fi          | kofi-key  |
      | Epidemic Sound | epi-key   |

  @core @9i/v1-brought-again @setup/v1-other-name-updated-in-place @setup/v1-again-keeps-my-changes @setup/v1-second-theme
  Scenario: V1 is brought across again
    Given I have the command "!hype"
    And an earlier ShowSteward brought V1's commands across switched off with no video, its "!hype" as "!hype2"
    And it brought V1's 2 timed messages
    When I bring everything across from Intermission V1
    Then each of V1's commands but "!clip" is here once, with its video
    And "!hype2" has its video
    And I was not asked about "!hype"
    And each of V1's timed messages is here once
    And the command "!hype" is as I left it
    When I turn off the command "!party"
    And I change the command "!party" to have:
      | what     | is |
      | Cooldown | 90 |
    And I bring everything across from Intermission V1
    Then the command "!party" has:
      | what     | is  |
      | On       | no  |
      | Cooldown | 90  |
    And my themes from V1 are "Intermission" and "Intermission 2"
    And the theme "Intermission" is as I left it

  @screen @9i/v1-program-missing @setup/choose-v1s-folder
  Scenario: V1's videos aren't where V1 installs itself
    Given V1's settings are on this PC, and V1's program isn't
    And I am on the Backups and moving page
    When I press "Start" on "From Intermission V1"
    Then the page says "V1's videos weren't found"
    And the keyboard is on "Choose V1's folder"
    And "Commands" says "Without V1's videos they come across switched off, with no animation."
    When I press "Choose V1's folder"
    And I choose the folder "D:\Not V1"
    Then the page says "No V1 videos in that folder. Choose the one with start.bat in it."
    When I press "Choose V1's folder"
    And I choose the folder "D:\Intermission"
    Then the page says "The program holds your 20 command videos"

  @screen @9i/v1-settings-missing @setup/v1-wrong-settings-file
  Scenario: V1's settings aren't there, and I choose the wrong file
    Given V1's settings aren't in its folder
    And I am on the Backups and moving page
    When I press "Start" on "From Intermission V1"
    Then the page says "V1's settings weren't found"
    And I can press "Choose the file"
    And I can't press "Read them"
    When I press "Choose the file"
    And I choose the file "other-config.json"
    And I press "Read them"
    Then the page says "This isn't V1's settings file"
    And I can press "Choose another file"

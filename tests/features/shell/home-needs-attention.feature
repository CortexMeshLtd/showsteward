Feature: Home says what needs a look

  @screen @9u/needs-attention
  Scenario: Everything that needs a look is on Home once, the worst first, with its way out
    Given the scene on air is "Gaming"
    And my overlay is open in OBS
    And I was signed out of Twitch
    And the overlay was taken out of the scene "Starting Soon"
    And my music is in every scene in OBS
    And I was signed out of Plex
    And my folder has missed the last 2 backups
    And the check of my rules fails
    And the update "2.0.4" is "ready"
    And the folder "Lo-fi" can't be found
    When I open the Home page
    Then the list "Needs attention" has:
      | what                                                          | button        | opens                               |
      | You were signed out of Twitch                                 | Fix           | signing in to Twitch                |
      | Your rules                                                    | Show me       | the Automation page                 |
      | "ShowSteward Overlay: Main" isn't in your Starting Soon scene | Show me       | the OBS page                        |
      | Music folder "Lo-fi" can't be reached                         | Show me       | my music folders, on the Music page |
      | You were signed out of Plex                                   | Sign in again | Plex, among my music's settings     |
      | Backups aren't being made                                     | Show me       | my backups by the clock             |
      | An update is ready                                            | What's new    | showsteward.com/whats-new           |
    And the Studio is on the Home page
    When I press "See Needs attention" on "Twitch"
    Then "Needs attention" is in view

  @screen @shell/muted-microphone-on-home
  Scenario: A muted microphone while I am live is on Home too
    Given I am live
    And my overlay is open in OBS
    And the source "Mic/Aux" is muted in OBS
    And my Plex server "Attic" is offline
    When I open the Home page
    Then the list "Needs attention" has:
      | what                            | button         | opens                                |
      | Your microphone is muted in OBS | Open dashboard | the dashboard                        |
      | Plex server "Attic" is offline  | Show me        | my Plex connection, on the Music page |

  @screen @shell/scenes-counted-on-home @shell/obs-warning-on-folded-group
  Scenario: Two scenes that lost their overlay are one line on Home, and a number in the menu
    Given the scene on air is "Gaming"
    And my overlay is open in OBS
    And the overlay was taken out of the scene "Starting Soon"
    And the overlay was taken out of the scene "BRB"
    When I open the Home page
    Then the list "Needs attention" has:
      | what                                                    | button  |
      | "ShowSteward Overlay: Main" isn't in two of your scenes | Show me |
    And the menu says "2" beside "Connections"
    When I open "Connections"
    Then the menu says "2" beside "OBS"
    And the menu says nothing beside "Connections"

  @screen @shell/one-missed-backup-is-quiet @shell/trouble-goes-when-put-right
  Scenario: One missed backup is nothing to worry about, and a trouble goes once it is put right
    Given my folder has missed the last 1 backup
    And my overlay is open in OBS
    And the folder "Lo-fi" can't be found
    When I open the Home page
    Then the list "Needs attention" has:
      | what                                  | button  |
      | Music folder "Lo-fi" can't be reached | Show me |
    When the folder "Lo-fi" can be found
    And 1 minute passes
    Then the page says "Nothing needs a look."

  @screen @shell/update-on-home
  Scenario Outline: Home says truly when an update installs
    Given the update "2.0.4" is "ready"
    And I chose "<choice>" for the update
    When I open the Home page
    Then "An update is ready" says that it installs "<when>"

    Examples:
      | choice           | when                                                   |
      | nothing          | only once I choose it                                  |
      | When I next quit | when I next quit ShowSteward, not when I only close it |

  @screen @shell/version-out-for-unsigned-copy
  Scenario: A test copy only says that a version is out
    Given my copy of ShowSteward is a test copy that isn't signed
    And the update "2.0.4" is "out"
    When I open the Home page
    Then the page says "Version 2.0.4 is out"
    And the page says "it never installs an update by itself"

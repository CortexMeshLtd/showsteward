Feature: Music that can't be reached for a while

  Background:
    Given I have these songs:
      | song        | from                   |
      | First Light | the folder "D:\Music"  |
      | Tidewater   | my Plex server "Attic" |
      | Second Wind | the folder "D:\Music"  |

  @core @78a/plex-goes-offline @78a/plex-is-back @78a/restart-adds-no-line @music/others-play-on
  Scenario: My Plex server goes offline and comes back
    Given "First Light" is playing
    And up next are:
      | song        |
      | Tidewater   |
      | Second Wind |
    When my Plex server "Attic" goes offline
    And 1 minute passes
    Then Activity has:
      | line                                                       | button |
      | Plex server "Attic" went offline. Its tracks were skipped. | Fix    |
    And Activity has it under "All" and "System", and not under "Alerts"
    When 2 minutes pass
    And "First Light" ends
    Then viewers can hear "Second Wind"
    And what has played says that "Tidewater" was skipped, and why
    When ShowSteward restarts
    And 3 minutes pass
    Then Activity says 'Plex server "Attic" went offline. Its tracks were skipped.' 1 time
    When my Plex server "Attic" comes back
    And 1 minute passes
    Then Activity says 'Plex server "Attic" is back.' 1 time
    And nothing in Activity has "Fix"

  @core @78a/music-folder-away @music/music-folder-back
  Scenario Outline: My music folder can't be reached for a while
    When the folder "D:\Music" <goes away>
    And 45 seconds pass
    Then Activity has:
      | line                                                               | note  | button |
      | Music folder "D:\Music" can't be reached. Its tracks were skipped. | <why> | Fix    |
    And the folder "D:\Music" says "<why>"
    When ShowSteward restarts
    And 45 seconds pass
    Then Activity doesn't say 'Music folder "D:\Music" is back.'
    When the folder "D:\Music" comes back
    And 15 seconds pass
    Then Activity says 'Music folder "D:\Music" is back.' 1 time
    And nothing in Activity has "Fix"

    Examples:
      | goes away              | why                                                                 |
      | is renamed             | The folder isn't there any more. It may have been moved or renamed. |
      | is on a drive I unplug | The drive isn't plugged in.                                         |

  @core @music/given-up-loses-fix
  Scenario: Nothing to fix once I have given it up
    When my Plex server "Attic" goes offline
    And 1 minute passes
    And the folder "D:\Music" is on a drive I unplug
    And 45 seconds pass
    Then Activity has:
      | line                                                               | button |
      | Music folder "D:\Music" can't be reached. Its tracks were skipped. | Fix    |
      | Plex server "Attic" went offline. Its tracks were skipped.         | Fix    |
    When I disconnect Plex
    And I remove the folder "D:\Music" from ShowSteward
    And 1 minute passes
    Then nothing in Activity has "Fix"
    And Activity doesn't say 'Plex server "Attic" is back.'
    And Activity doesn't say 'Music folder "D:\Music" is back.'

  @core @music/stops-and-says-why @music/carries-on-when-back
  Scenario: The music stops when all of it has gone, and carries on when it is back
    Given my Plex server "Attic" is offline
    And "Starter music" is off
    And "First Light" is playing
    And up next are:
      | song        |
      | Second Wind |
    When the folder "D:\Music" is on a drive I unplug
    And "First Light" ends
    Then viewers hear nothing
    And I am told "The drive isn't plugged in."
    When the folder "D:\Music" comes back
    And 15 seconds pass
    Then "Second Wind" is playing
    When the folder "D:\Music" is on a drive I unplug
    And "Second Wind" ends
    And I press "Pause"
    And the folder "D:\Music" comes back
    And 15 seconds pass
    Then viewers hear nothing

  @screen @78a/fix-opens-plex
  Scenario: Fix opens the place to put it right
    Given Activity says that my Plex server "Attic" and the folder "D:\Music" can't be reached
    When I open the dashboard
    Then the line about "Attic" is red
    And the line about "D:\Music" is red
    When I press "Fix" on the line about "Attic"
    Then the Plex libraries page opens
    When I press "Fix" on the line about "D:\Music"
    Then the Sources page opens

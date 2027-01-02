Feature: The dashboard says when donations or Plex have stopped

  @screen @75/kofi-donations-delayed
  Scenario: Ko-fi's donations are delayed
    Given Ko-fi is connected
    And it is "20:41"
    And Kettle_Kat donated £5.00 on Ko-fi
    When the relay can't be reached
    And I open the dashboard
    Then the dashboard says:
      | words                                              |
      | Ko-fi donations are delayed                        |
      | The relay keeps Ko-fi donations for up to 72 hours |
      | Ko-fi delayed                                      |
    When I press "Details" on "Ko-fi donations are delayed"
    Then the dashboard says "last donation received 20:41 (£5.00, Kettle_Kat)"
    When I press "Not now"
    Then "Ko-fi donations are delayed" is folded into one row
    And I can press "Try now"
    When the relay answers again
    And I press "Try now"
    Then I am told "Trying Ko-fi again"
    And the dashboard doesn't say "Ko-fi donations are delayed"

  @screen @donations/still-working-is-true
  Scenario: Still working names only what really works
    Given I am not signed in to Twitch
    And my overlay is open in OBS
    And Tiltify is connected
    And Ko-fi is connected
    When the relay can't be reached
    And I open the dashboard
    Then "Still working" says "Overlays"
    And "Still working" says "Tiltify donations"
    And "Still working" doesn't say "Ko-fi"
    And "Still working" doesn't say "Twitch"

  @screen @75/tiltify-disconnected
  Scenario: Tiltify has disconnected, until I sign in again
    Given I follow "Cats in hats" on Tiltify
    And the dashboard is open
    When Tiltify ends ShowSteward's sign-in
    Then the dashboard says "Tiltify has disconnected"
    And the dashboard says "Tiltify still takes them, so nothing is lost on their side."
    When I press "Reconnect Tiltify"
    And I sign in to Tiltify
    Then the dashboard doesn't say "Tiltify has disconnected"
    And I follow "Cats in hats" on Tiltify

  @screen @donations/dashboard-after-pretend-message
  Scenario: A pretend donation doesn't make the dashboard say that mine have stopped
    Given Ko-fi is connected
    When somebody sends a pretend donation of £500.00 to my Ko-fi link
    And I open the dashboard
    Then the dashboard says "One message to your Ko-fi link had the wrong verification token and was ignored."
    And the dashboard doesn't say "Ko-fi has disconnected"
    And the dashboard doesn't say "donations through Ko-fi don't show as alerts"

  @screen @75/connections-rows
  Scenario: Connections says that each service is listening, and Fix helps the one that isn't
    Given Tiltify is connected
    And StreamElements isn't connected
    And Kettle_Kat donated £5.00 on Ko-fi
    When 9 minutes pass
    And I open "Connections"
    Then these say:
      | what    | says                                     |
      | Ko-fi   | Listening · last donation 9 minutes ago  |
      | Tiltify | Listening · no donations yet             |
    And "Connections" doesn't say "StreamElements"
    When the relay can't be reached
    And I press "Fix" on "Ko-fi"
    Then I am told "Trying Ko-fi again"
    When the relay no longer accepts my Ko-fi link
    Then "Ko-fi" says "The relay no longer accepts your Ko-fi link."
    When Tiltify ends ShowSteward's sign-in
    And I press "Fix" on "Tiltify"
    Then the Tiltify page opens

  @screen @donations/connections-decks-row
  Scenario Outline: Connections names my decks
    Given my "<deck>" is connected as a deck
    When I open "Connections"
    Then "Decks" says "<words>"

    Examples:
      | deck        | words                 |
      | phone       | 1 phone paired        |
      | Stream Deck | Stream Deck connected |
      | Loupedeck   | Loupedeck connected   |

  @screen @75/plex-server-offline
  Scenario: My Plex server is offline
    Given my Plex server "Attic" is offline
    And my overlay is open in OBS
    And my library has 412 songs in folders of my own
    And up next are:
      | song      | by            | from  |
      | Tidewater | Moss Radio    | Attic |
      | Amber     | Quiet Harbour | Attic |
    When I open the dashboard
    Then the dashboard says:
      | words                                 |
      | Your Plex server "Attic" is offline   |
      | 2 Plex tracks skipped                 |
      | Plex offline                          |
    And "Still working" says "Local music (412 tracks)"
    And "Still working" says "Now-playing overlay"
    When I press "Show"
    Then the list "2 Plex tracks skipped" has:
      | song      | by            |
      | Tidewater | Moss Radio    |
      | Amber     | Quiet Harbour |

  @screen @donations/plex-card-put-away @donations/bring-plex-card-back
  Scenario Outline: Not now twice puts the Plex card away, and it comes back when I ask for help
    Given my Plex server "Attic" is offline
    And OBS is connected
    And the dashboard is open
    When I press "Not now"
    Then 'Your Plex server "Attic" is offline' is folded into one row
    When I press "Not now"
    Then the dashboard doesn't say 'Your Plex server "Attic" is offline'
    When I open <where>
    And I press "<button>" on "Plex"
    Then the dashboard says 'Your Plex server "Attic" is offline'

    Examples:
      | where                   | button         |
      | "Connections"           | Fix            |
      | the Plex libraries page | Help me fix it |
      | the Diagnostics page    | Fix            |

  @screen @donations/remove-plex-server-asks
  Scenario: Removing the server asks first
    Given my Plex server "Attic" is offline
    And my library has 8768 songs from "Attic"
    And the dashboard is open
    When I press "Remove this server"
    Then I am asked 'Remove the Plex server "Attic"?'
    And 'Remove the Plex server "Attic"?' says "Its 8,768 tracks leave your library. Nothing is deleted from Plex itself"
    When I answer "Keep it"
    Then the dashboard says 'Your Plex server "Attic" is offline'
    When I press "Remove this server"
    And I answer "Remove server"
    Then I am told '"Attic" removed'

  @core @donations/plex-tracks-skipped @donations/plex-retry @donations/remove-plex-server
  Scenario: My own music carries on without Plex, until the server is back or removed
    Given my Plex server "Attic" is offline
    And "First Light" is playing
    And up next are:
      | song      | from     |
      | Tidewater | Attic    |
      | Open Road | My music |
    When "First Light" ends
    Then "Open Road" is playing
    When my Plex server "Attic" comes back
    And I press "Retry"
    And I play "Tidewater"
    Then "Tidewater" is playing
    When I remove the Plex server "Attic"
    Then "Tidewater" isn't in my library
    And nothing is deleted from Plex
    And I am still signed in to Plex

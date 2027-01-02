Feature: My Plex libraries

  @screen @36/plex-libraries @music/plex-page-offline @music/plex-slow-way-round @music/plex-page-asks-sign-in
  Scenario: The Plex libraries page, while my server comes and goes
    Given Plex is connected
    And my Plex server "Attic" has the libraries:
      | library    | songs | artists | read                | label          |
      | Music      | 8412  | 612     | 6 minutes ago       | Play on stream |
      | Picks      | 356   | 40      | 220 of them so far  | Do not stream  |
      | Audiobooks | 356   | 40      | never: switched off |                |
    When I open the Plex libraries page
    Then these say:
      | what       | says                                                             |
      | Music      | In sync · 8,412 tracks · 612 artists · last synced 6 minutes ago |
      | Picks      | Syncing · 220 of 356 tracks                                      |
      | Audiobooks | Not included · 356 tracks                                        |
    And each library has its label and its switch
    And "Picks" says "Do not stream"
    When my Plex server "Attic" goes offline
    Then the page says:
      | words                               |
      | Your Plex server "Attic" is offline |
      | trying again every 30 seconds       |
    And I can press:
      | button         |
      | Try again      |
      | Help me fix it |
    When my Plex server "Attic" comes back
    Then the page doesn't say 'Your Plex server "Attic" is offline'
    When my Plex server "Attic" can only be reached through Plex's own servers
    Then the page says:
      | words                                                  |
      | "Attic" is being reached through Plex's own servers    |
      | There is no direct way to it just now, so this is slow |
    When Plex ends my sign-in
    Then the page says:
      | words                                                                                                                           |
      | Plex needs you to sign in again                                                                                                 |
      | Plex ended this sign-in. That happens after a password change, or when ShowSteward is removed from your Plex account's devices. |
    And I can press "Sign in again"

  @core @music/plex-read-breaks-off @music/plex-sync-now @music/plex-library-switched
  Scenario: Reading a Plex library, and keeping it up to date
    Given "Starter music" is off
    And my Plex server "Attic" has the libraries:
      | library | songs | label          |
      | Music   | 356   | Play on stream |
    And my Plex server "Attic" went offline when 220 songs had been read
    When my Plex server "Attic" comes back
    Then my library has 356 songs
    And no song is in my library twice
    When the song "Second Wind" is added to "Music" on "Attic"
    And I press "Sync now"
    Then "Second Wind" is in my library
    When I turn off the Plex library "Music"
    Then "Second Wind" isn't in my library
    When I turn on the Plex library "Music"
    Then "Second Wind" is in my library

  @core @music/plex-library-unshared @music/plex-library-shared-again
  Scenario: A library I use is no longer shared, and then is again
    Given my Plex server "Attic" has the libraries:
      | library          | songs | label         |
      | Picks for stream | 30    | Do not stream |
    And "Tidewater" from it is a favourite of mine
    When "Attic" stops sharing "Picks for stream"
    Then "Picks for stream" stays on my list, with "Your Plex server no longer lists this library."
    And "Picks for stream" is labelled "Do not stream"
    When "Attic" shares "Picks for stream" again
    And 1 minute passes
    And I play "Tidewater"
    Then I can hear "Tidewater"
    And "Tidewater" is a favourite

  @core @music/change-to-server-away @music/change-plex-server
  Scenario: Changing to another Plex server
    Given my Plex server "Attic" has the libraries:
      | library | songs | label          |
      | Music   | 220   | Play on stream |
    And my Plex server "Shed NAS" is offline
    When I press "Use Shed NAS"
    Then I am told:
      | words                                         |
      | Your Plex server "Shed NAS" can't be reached. |
    And "Tidewater" is in my library
    When my Plex server "Shed NAS" comes back
    And I press "Use Shed NAS"
    Then "Tidewater" isn't in my library

  @core @music/tell-plex-what-i-played
  Scenario: Telling Plex what I played
    Given "Tell Plex what you played" is on
    And "Tidewater" from Plex is playing
    When "Tidewater" ends
    Then Plex counts 1 play of "Tidewater"
    When I turn off "Tell Plex what you played"
    And I play "Tidewater"
    And "Tidewater" ends
    Then Plex counts 1 play of "Tidewater"

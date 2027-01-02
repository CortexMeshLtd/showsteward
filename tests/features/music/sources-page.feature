Feature: Where my music comes from

  @screen @36/sources-listed @36/folder-label-and-note @music/folder-row-says-more @music/folder-note @music/labels-explained
  Scenario: The Sources page, its labels and my notes
    Given "Starter music" is on
    And I have these folders:
      | folder   | songs | label          | note         | where               |
      | My music | 412   | Play on stream | My own music | on this PC          |
      | Quiet    | 412   | Do not stream  |              | on this PC          |
      | Shed NAS | 412   | Play on stream |              | on another computer |
    And my Plex server "Attic" has the libraries:
      | library | songs | label          |
      | Music   | 220   | Play on stream |
    And the web player has the site "Moss Radio"
    And ShowSteward follows "Spotify"
    When I open the Sources page
    Then these say:
      | what               | says                                                     |
      | Folders on this PC | My music · Quiet · Shed NAS                              |
      | Plex               | Music                                                    |
      | Other places       | Starter music · Web player · What another app is playing |
      | My music           | your note: "My own music" · 412 tracks · Play on stream  |
      | Quiet              | skipped while you're live · 412 tracks · Do not stream   |
      | Shed NAS           | network folder · 412 tracks · Play on stream             |
      | Music              | Play on stream                                           |
      | Starter music      | Play on stream                                           |
      | Moss Radio         | Play on stream                                           |
    And the page names no music service that can't be used
    When I choose "Do not stream" for "Shed NAS"
    And I open "Shed NAS: Do not stream. Change the label"
    And I type "Bought on Bandcamp" in "Your note (optional)"
    And I press the key "Enter"
    And I go to another page and come back
    Then "Shed NAS" says 'network folder · your note: "Bought on Bandcamp" · 412 tracks · Do not stream'
    When I press "About the labels"
    Then the page says:
      | words                                                                                       |
      | Your viewers hear it, and so do you.                                                        |
      | Only you hear it. It is skipped while you're live, even if it's in a playlist or the queue. |

  @screen @36/labels-line-up
  Scenario Outline: The Sources page is easy to read down
    Given I have folders, Plex libraries and sites in the web player
    And the Studio is <window>
    When I open the Sources page
    Then the label buttons in each column start one under the other
    And the groups are in "<columns>"
    And no line repeats "Local", "Plex" or "Web"
    And Plex's "Sign out" is on the same line as its heading

    Examples:
      | window       | columns                             |
      | 1920 by 1080 | two columns that start level        |
      | 720 by 512   | one column, with counts under names |

  @screen @36/web-player-sites @music/site-form-empty @music/site-refused-in-form @music/remove-site-asks @music/ready-made-sites-stay
  Scenario: Adding a site to the web player, and taking it away
    Given I am on the Sources page
    When I press "Add a site"
    And I press "Add site"
    Then I am told "Give the site a name and its address."
    When I fill in:
      | box     | words       |
      | Name    | Router      |
      | Address | 192.168.0.1 |
    And I press "Add site"
    Then I am told "That address is on this computer or your own network. Use a website's own address, starting with https://."
    And "Address" has the words "192.168.0.1"
    When I fill in:
      | box     | words         |
      | Name    | Moss Radio    |
      | Address | radio.example |
    And I press "Add site"
    Then "Moss Radio" says "radio.example · Play on stream"
    And only "Moss Radio" has a button to remove it
    When I press "Remove Moss Radio"
    Then I am asked "Remove Moss Radio?"
    And the page says "ShowSteward forgets your sign-in to this site"
    When I answer "Keep it"
    Then "Moss Radio" is in the list

  @screen @music/web-player-off
  Scenario: Switching the web player off
    Given the web player has the site "Moss Radio"
    And I am on the Sources page
    When I turn off "Web player"
    And I open the Web player page
    Then the page says "The web player is switched off"
    And none of its sites can be opened
